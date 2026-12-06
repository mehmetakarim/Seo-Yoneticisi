use std::io;
use std::net::{Ipv4Addr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::{OnceCell, Semaphore};
use uuid::Uuid;

struct PlayerHost {
    address: SocketAddr,
    path: String,
}

static PLAYER_HOST: OnceCell<Arc<PlayerHost>> = OnceCell::const_new();
const PLAYER_PROGRESS_SCRIPT: &str = include_str!("chat_video_progress.js");

pub(super) fn valid_video_id(id: &str) -> bool {
    id.len() == 11
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

// The HTTP loopback wrapper supplies WKWebView's missing Referer and keeps the
// YouTube IFrame API on a separate origin from the desktop app.
#[tauri::command]
pub async fn team_chat_video_embed(video_id: String, start_seconds: u32) -> Result<String, String> {
    if !valid_video_id(&video_id) {
        return Err("YouTube video bağlantısı geçersiz.".into());
    }
    let host = PLAYER_HOST
        .get_or_try_init(start_player_host)
        .await
        .map_err(|_| "YouTube oynatıcısı başlatılamadı.")?;
    Ok(format!(
        "http://{}{}/?id={video_id}&start={start_seconds}",
        host.address, host.path
    ))
}

async fn start_player_host() -> io::Result<Arc<PlayerHost>> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await?;
    let host = Arc::new(PlayerHost {
        address: listener.local_addr()?,
        path: format!("/{}", Uuid::new_v4().simple()),
    });
    tauri::async_runtime::spawn(serve(listener, Arc::clone(&host)));
    Ok(host)
}

async fn serve(listener: TcpListener, host: Arc<PlayerHost>) {
    let slots = Arc::new(Semaphore::new(8));
    while let Ok((stream, _)) = listener.accept().await {
        let Ok(slot) = Arc::clone(&slots).try_acquire_owned() else {
            continue;
        };
        let host = Arc::clone(&host);
        tokio::spawn(async move {
            let _slot = slot;
            let _ = tokio::time::timeout(Duration::from_secs(5), respond(stream, &host)).await;
        });
    }
}

async fn respond(
    mut stream: impl AsyncRead + AsyncWrite + Unpin,
    host: &PlayerHost,
) -> io::Result<()> {
    let mut headers = [0; 8192];
    let mut filled = 0;
    while filled < headers.len() {
        let received = stream.read(&mut headers[filled..]).await?;
        if received == 0 {
            break;
        }
        let end = filled + received;
        if headers[filled.saturating_sub(3)..end]
            .windows(4)
            .any(|bytes| bytes == b"\r\n\r\n")
        {
            filled = end;
            break;
        }
        filled = end;
    }
    let script_nonce = Uuid::new_v4().simple().to_string();
    let Some(body) = player_page(host, &headers[..filled], &script_nonce) else {
        stream
            .write_all(b"HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n")
            .await?;
        return stream.shutdown().await;
    };
    let response = format!(
        "HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Type: text/html; charset=utf-8\r\n\
         Referrer-Policy: strict-origin-when-cross-origin\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n\
         Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-{script_nonce}' https://www.youtube.com/iframe_api https://www.youtube.com/s/player/; frame-src https://www.youtube-nocookie.com; base-uri 'none'; form-action 'none'\r\n\
         Content-Length: {}\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(response.as_bytes()).await?;
    stream.shutdown().await
}

fn player_page(host: &PlayerHost, bytes: &[u8], script_nonce: &str) -> Option<String> {
    let mut headers = [httparse::EMPTY_HEADER; 32];
    let mut request = httparse::Request::new(&mut headers);
    if !request.parse(bytes).ok()?.is_complete() || request.method != Some("GET") {
        return None;
    }
    let mut authorities = request
        .headers
        .iter()
        .filter(|header| header.name.eq_ignore_ascii_case("host"));
    if authorities.next()?.value != host.address.to_string().as_bytes()
        || authorities.next().is_some()
    {
        return None;
    }
    let query = request
        .path?
        .strip_prefix(&host.path)?
        .strip_prefix("/?id=")?;
    let (id, seconds) = query.split_once("&start=")?;
    let start = seconds.parse::<u32>().ok()?;
    if !valid_video_id(id) {
        return None;
    }
    let authority = host.address;
    Some(format!(
        r#"<!doctype html>
<meta charset="utf-8">
<title>YouTube</title>
<style>html,body,iframe{{width:100%;height:100%;margin:0;border:0;background:#000}}iframe{{display:block}}</style>
<iframe id="youtube-player" data-video-id="{id}"
  src="https://www.youtube-nocookie.com/embed/{id}?playsinline=1&amp;autoplay=1&amp;start={start}&amp;enablejsapi=1&amp;origin=http%3A%2F%2F{authority}"
  title="YouTube video oynatıcısı" referrerpolicy="strict-origin-when-cross-origin"
  allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>
<script nonce="{script_nonce}">{PLAYER_PROGRESS_SCRIPT}</script>
<script async src="https://www.youtube.com/iframe_api"></script>"#
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_host() -> PlayerHost {
        PlayerHost {
            address: "127.0.0.1:38525".parse().unwrap(),
            path: "/sample-path".into(),
        }
    }

    #[test]
    fn wrapper_emits_only_valid_youtube_embed() {
        let host = test_host();
        let request =
            b"GET /sample-path/?id=M7lc1UVf-VE&start=42 HTTP/1.1\r\nHost: 127.0.0.1:38525\r\n\r\n";
        let html = player_page(&host, request, "test-nonce").unwrap();
        assert!(html.contains("https://www.youtube-nocookie.com/embed/M7lc1UVf-VE?"));
        assert!(html.contains("start=42"));
        assert!(html.contains(r#"referrerpolicy="strict-origin-when-cross-origin""#));
        assert!(html.contains("enablejsapi=1&amp;origin=http%3A%2F%2F127.0.0.1:38525"));
        assert!(html.contains(r#"data-video-id="M7lc1UVf-VE""#));
        assert!(html.contains(r#"<script nonce="test-nonce">"#));
        assert!(html.contains(r#"src="https://www.youtube.com/iframe_api""#));
    }

    #[test]
    fn wrapper_rejects_other_hosts_paths_methods_and_values() {
        let host = test_host();
        for (method, authority, uri) in [
            ("GET", "example.com", "/sample-path/?id=M7lc1UVf-VE&start=2"),
            ("GET", "127.0.0.1:38525", "/settings"),
            (
                "POST",
                "127.0.0.1:38525",
                "/sample-path/?id=M7lc1UVf-VE&start=2",
            ),
            (
                "GET",
                "127.0.0.1:38525",
                "/sample-path/?id=x%22%3E%3Ciframe&start=2",
            ),
            (
                "GET",
                "127.0.0.1:38525",
                "/sample-path/?id=M7lc1UVf-VE&start=2&src=other",
            ),
            (
                "GET",
                "127.0.0.1:38525",
                "http://127.0.0.1:38525/sample-path/?id=M7lc1UVf-VE&start=2",
            ),
        ] {
            let request = format!("{method} {uri} HTTP/1.1\r\nHost: {authority}\r\n\r\n");
            assert!(player_page(&host, request.as_bytes(), "test-nonce").is_none());
        }
    }

    #[tokio::test]
    async fn player_response_contains_playback_and_referrer_headers() {
        let (mut client, server) = tokio::io::duplex(4096);
        let host = test_host();
        let target = format!(
            "GET /sample-path/?id=M7lc1UVf-VE&start=42 HTTP/1.1\r\nHost: {}\r\n\r\n",
            host.address
        );
        client.write_all(target.as_bytes()).await.unwrap();
        let mut reply = String::new();
        let (served, read) =
            tokio::join!(respond(server, &host), client.read_to_string(&mut reply));
        served.unwrap();
        read.unwrap();
        assert!(reply.starts_with("HTTP/1.1 200 OK\r\n"));
        assert!(reply.contains("\r\nReferrer-Policy: strict-origin-when-cross-origin\r\n"));
        assert!(reply.contains("\r\nCache-Control: no-store\r\n"));
        assert!(reply.contains("embed/M7lc1UVf-VE?playsinline=1&amp;autoplay=1&amp;start=42"));
        let nonce = reply
            .split_once("script-src 'nonce-")
            .unwrap()
            .1
            .split_once('\'')
            .unwrap()
            .0;
        assert!(Uuid::parse_str(nonce).is_ok());
        assert!(reply.contains(&format!(r#"<script nonce="{nonce}">"#)));
    }
}
