//! Fetch a public chat link without executing the page or exposing session credentials.

use base64::{engine::general_purpose::STANDARD, Engine as _};
use html5ever::tokenizer::states::RawKind;
use html5ever::tokenizer::{
    BufferQueue, CharacterTokens, EndTag, StartTag, Tag, TagToken, Token, TokenSink,
    TokenSinkResult, Tokenizer,
};
use reqwest::header::{ACCEPT, CONTENT_TYPE, LOCATION};
use reqwest::{Client, Response, Url};
use serde::Serialize;
use std::cell::RefCell;
use std::net::{IpAddr, SocketAddr};
use std::time::Duration;
use tokio::sync::Semaphore;

const MAX_HTML_BYTES: usize = 256 * 1024;
const MAX_IMAGE_BYTES: usize = 512 * 1024;
const MAX_IMAGE_PIXELS: usize = 12_000_000;
const MAX_REDIRECTS: usize = 3;
const PAGE_TIMEOUT: Duration = Duration::from_secs(5);
const IMAGE_TIMEOUT: Duration = Duration::from_secs(4);
static PREVIEW_REQUESTS: Semaphore = Semaphore::const_new(4);

#[derive(Serialize)]
pub struct LinkPreview {
    title: Option<String>,
    description: Option<String>,
    image: Option<String>,
}

#[derive(Default)]
struct Head {
    og_title: Option<String>,
    og_description: Option<String>,
    description: Option<String>,
    image: Option<String>,
    secure_image: Option<String>,
    title: String,
    in_title: bool,
    ended: bool,
}

fn attr<'a>(tag: &'a Tag, name: &str) -> Option<&'a str> {
    tag.attrs
        .iter()
        .find(|attr| attr.name.local.as_ref() == name)
        .map(|attr| attr.value.trim())
        .filter(|value| !value.is_empty())
}

fn compact_text(value: &str, max_length: usize) -> Option<String> {
    let value: String = value
        .split_whitespace()
        .flat_map(|word| {
            word.chars()
                .filter(|character| !character.is_control())
                .chain([' '])
        })
        .take(max_length)
        .collect();
    let value = value.trim_end();
    (!value.is_empty()).then(|| value.to_owned())
}

#[derive(Default)]
struct HeadSink(RefCell<Head>);

impl TokenSink for HeadSink {
    type Handle = ();

    fn process_token(&self, token: Token, _: u64) -> TokenSinkResult<()> {
        let mut head = self.0.borrow_mut();
        if head.ended {
            return TokenSinkResult::Continue;
        }
        match token {
            TagToken(tag) if tag.kind == StartTag => match tag.name.as_ref() {
                "body" => head.ended = true,
                "script" => return TokenSinkResult::RawData(RawKind::ScriptData),
                "style" => return TokenSinkResult::RawData(RawKind::Rawtext),
                "title" => {
                    head.in_title = head.title.is_empty();
                    return TokenSinkResult::RawData(RawKind::Rcdata);
                }
                "meta" => {
                    if let (Some(name), Some(value)) = (
                        attr(&tag, "property").or_else(|| attr(&tag, "name")),
                        attr(&tag, "content"),
                    ) {
                        match name.to_ascii_lowercase().as_str() {
                            "og:title" if head.og_title.is_none() => {
                                head.og_title = compact_text(value, 150);
                            }
                            "og:description" if head.og_description.is_none() => {
                                head.og_description = compact_text(value, 280);
                            }
                            "description" if head.description.is_none() => {
                                head.description = compact_text(value, 280);
                            }
                            "og:image" | "og:image:url"
                                if head.image.is_none() && value.len() <= 2048 =>
                            {
                                head.image = Some(value.to_owned());
                            }
                            "og:image:secure_url"
                                if head.secure_image.is_none() && value.len() <= 2048 =>
                            {
                                head.secure_image = Some(value.to_owned());
                            }
                            _ => {}
                        }
                    }
                }
                _ => {}
            },
            TagToken(tag) if tag.kind == EndTag => match tag.name.as_ref() {
                "head" => head.ended = true,
                "title" => head.in_title = false,
                _ => {}
            },
            CharacterTokens(text) if head.in_title && head.title.len() < 1024 => {
                head.title.extend(text.chars().take(256));
            }
            _ => {}
        }
        TokenSinkResult::Continue
    }
}

fn parse_head(html: &[u8]) -> Head {
    let input = BufferQueue::default();
    input.push_back(String::from_utf8_lossy(html).as_ref().into());
    let tokenizer = Tokenizer::new(HeadSink::default(), Default::default());
    let _ = tokenizer.feed(&input);
    tokenizer.end();
    tokenizer.sink.0.into_inner()
}

fn public_address(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(address) => {
            let [first, second, third, _] = address.octets();
            !matches!(
                (first, second, third),
                (0 | 10 | 127 | 224..=255, _, _)
                    | (100, 64..=127, _)
                    | (169, 254, _)
                    | (172, 16..=31, _)
                    | (192, 0, 0 | 2)
                    | (192, 88, 99)
                    | (192, 168, _)
                    | (198, 18 | 19, _)
                    | (198, 51, 100)
                    | (203, 0, 113)
            )
        }
        IpAddr::V6(address) => {
            let [first, second, ..] = address.segments();
            // Require global unicast. Exclude protocol assignments, documentation and 6to4.
            (0x2000..0x4000).contains(&first)
                && !(first == 0x2001 && (second < 0x0200 || second == 0x0db8))
                && !matches!(first, 0x2002 | 0x3fff)
        }
    }
}

fn public_target(url: &Url) -> Option<(&str, u16)> {
    if url.as_str().len() > 2048
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
    {
        return None;
    }
    let port = match url.scheme() {
        "http" => 80,
        "https" => 443,
        _ => return None,
    };
    if url.query_pairs().any(|(key, _)| {
        let key = key.to_ascii_lowercase().replace('-', "_");
        [
            "token",
            "secret",
            "password",
            "credential",
            "signature",
            "api_key",
            "apikey",
            "session",
        ]
        .iter()
        .any(|fragment| key.contains(fragment))
            || matches!(key.as_str(), "auth" | "code" | "key" | "sig")
    }) {
        return None;
    }
    let host = url.host_str()?;
    let ip = host.trim_matches(['[', ']']).parse::<IpAddr>();
    if let Ok(ip) = ip {
        return public_address(ip).then_some((host, port));
    }
    if !host.contains('.')
        || host.ends_with('.')
        || [
            ".localhost",
            ".local",
            ".internal",
            ".home.arpa",
            ".test",
            ".invalid",
            ".onion",
            ".lan",
        ]
        .iter()
        .any(|suffix| host.ends_with(suffix))
    {
        return None;
    }
    Some((host, port))
}

async fn get_public(mut url: Url, accept: &str) -> Option<(Url, Response)> {
    url.set_fragment(None);
    for _ in 0..=MAX_REDIRECTS {
        let (host, port) = public_target(&url)?;
        let mut builder = Client::builder()
            .connect_timeout(Duration::from_secs(2))
            .redirect(reqwest::redirect::Policy::none())
            .no_proxy()
            .user_agent("Inside Manager Link Preview");
        if host.trim_matches(['[', ']']).parse::<IpAddr>().is_err() {
            let lookup = tokio::net::lookup_host((host, port)).await.ok()?;
            let addresses: Vec<SocketAddr> = lookup.collect();
            if addresses.is_empty()
                || addresses
                    .iter()
                    .any(|address| !public_address(address.ip()))
            {
                return None;
            }
            // Use the vetted addresses for this hop without resolving the host a second time.
            builder = builder.resolve_to_addrs(host, &addresses);
        }
        let response = builder
            .build()
            .ok()?
            .get(url.clone())
            .header(ACCEPT, accept)
            .send()
            .await
            .ok()?;
        if response.status().is_success() {
            return Some((url, response));
        }
        if !matches!(response.status().as_u16(), 301 | 302 | 303 | 307 | 308) {
            return None;
        }
        let destination = response.headers().get(LOCATION)?.to_str().ok()?;
        let mut next = url.join(destination).ok()?;
        if url.scheme() == "https" && next.scheme() != "https" {
            return None;
        }
        next.set_fragment(None);
        url = next;
    }
    None
}

async fn read_bounded(mut response: Response, limit: usize, allow_prefix: bool) -> Option<Vec<u8>> {
    if !allow_prefix
        && response
            .content_length()
            .is_some_and(|length| length > limit as u64)
    {
        return None;
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        let remaining = limit - bytes.len();
        if chunk.len() > remaining && !allow_prefix {
            return None;
        }
        bytes.extend_from_slice(&chunk[..chunk.len().min(remaining)]);
        if allow_prefix && bytes.len() == limit {
            break;
        }
    }
    Some(bytes)
}

async fn load_head(url: Url) -> Option<(Url, Head)> {
    let (url, response) = get_public(url, "text/html, application/xhtml+xml").await?;
    let mime = response
        .headers()
        .get(CONTENT_TYPE)?
        .to_str()
        .ok()?
        .split(';')
        .next()?
        .trim()
        .to_ascii_lowercase();
    if !matches!(mime.as_str(), "text/html" | "application/xhtml+xml") {
        return None;
    }
    let body = read_bounded(response, MAX_HTML_BYTES, true).await?;
    Some((url, parse_head(&body)))
}

fn image_mime(image: &[u8]) -> Option<&'static str> {
    let mime = if image.starts_with(b"\xff\xd8\xff") {
        "image/jpeg"
    } else if image.starts_with(b"\x89PNG\r\n\x1a\n") {
        "image/png"
    } else if image.starts_with(b"RIFF") && image.get(8..12) == Some(b"WEBP") {
        "image/webp"
    } else {
        return None;
    };
    let size = imagesize::blob_size(image).ok()?;
    let pixels = size.width.checked_mul(size.height)?;
    (pixels > 0 && pixels <= MAX_IMAGE_PIXELS).then_some(mime)
}

async fn load_bitmap(url: Url) -> Option<String> {
    let (_, response) = get_public(url, "image/jpeg, image/png, image/webp").await?;
    let bytes = read_bounded(response, MAX_IMAGE_BYTES, false).await?;
    let mime = image_mime(&bytes)?;
    Some(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

async fn timed_bitmap(url: Url) -> Option<String> {
    tokio::time::timeout(IMAGE_TIMEOUT, load_bitmap(url))
        .await
        .ok()?
}

pub async fn preview(raw_url: &str, video_id: Option<&str>) -> Option<LinkPreview> {
    let _permit = PREVIEW_REQUESTS.acquire().await.ok()?;
    if let Some(id) = video_id {
        if id.len() != 11
            || !id
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
        {
            return None;
        }
        let url = Url::parse(&format!("https://i.ytimg.com/vi/{id}/hqdefault.jpg")).ok()?;
        return Some(LinkPreview {
            title: None,
            description: None,
            image: Some(timed_bitmap(url).await?),
        });
    }

    let url = Url::parse(raw_url).ok()?;
    let (final_url, head) = tokio::time::timeout(PAGE_TIMEOUT, load_head(url))
        .await
        .ok()??;
    let image_url = head.secure_image.as_deref().or(head.image.as_deref());
    let image = match image_url.and_then(|url| final_url.join(url).ok()) {
        Some(url) if final_url.scheme() != "https" || url.scheme() == "https" => {
            timed_bitmap(url).await
        }
        _ => None,
    };
    let title = head.og_title.or_else(|| compact_text(&head.title, 150));
    let description = head.og_description.or(head.description);
    if title.is_none() && description.is_none() && image.is_none() {
        return None;
    }
    Some(LinkPreview {
        title,
        description,
        image,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_open_graph_head_without_treating_script_as_markup() {
        let html = br#"<html><head><title>Fallback &amp; Tools</title>
            <script>const value = '<meta property="og:title" content="wrong">';</script>
            <meta content='Catalog &amp; SEO' property=og:title>
            <meta property="og:description" content="Example > description">
            <meta property=og:image content=/media/catalog.png>
            </head><body><meta property=og:image:secure_url content=https://example.com/not-head.jpg>"#;
        let head = parse_head(html);
        assert_eq!(head.og_title.as_deref(), Some("Catalog & SEO"));
        assert_eq!(head.title, "Fallback & Tools");
        assert_eq!(
            head.og_description.as_deref(),
            Some("Example > description")
        );
        assert_eq!(head.image.as_deref(), Some("/media/catalog.png"));
        assert!(head.secure_image.is_none());
    }

    #[test]
    fn public_targets_reject_local_protocols_ports_addresses_and_credentials() {
        for raw in [
            "file:///example",
            "http://localhost/",
            "http://box.local/",
            "http://127.0.0.1/",
            "http://10.10.0.3/",
            "http://100.64.2.1/",
            "http://169.254.0.1/",
            "http://[::ffff:127.0.0.1]/",
            "http://[fd00::3]/",
            "http://[2002:7f00:1::]/",
            "http://[2001:db8::1]/",
            "http://[3fff:123::1]/",
            "https://example.com:444/",
            "https://user:password@example.com/",
            "https://example.com/?X-Amz-Signature=secret",
        ] {
            assert!(public_target(&Url::parse(raw).unwrap()).is_none(), "{raw}");
        }
        for raw in [
            "http://1.1.1.1/",
            "https://example.com/a?category=hp",
            "https://[2606:4700:4700::1111]/",
        ] {
            assert!(public_target(&Url::parse(raw).unwrap()).is_some(), "{raw}");
        }
        assert!(image_mime(b"<svg xmlns=\"http://www.w3.org/2000/svg\"/>").is_none());
    }
}
