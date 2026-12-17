"""Validate an SQLite GSC backup and optionally generate an atomic pilot import."""

import argparse
from collections import Counter
from datetime import date, timedelta
import hashlib
import json
from pathlib import Path
import sqlite3
from uuid import UUID


def period(rows, start, end):
    start, end = start.isoformat(), end.isoformat()
    window = [row for row in rows if start <= row['day'] <= end and row['impressions'] > 0]
    clicks = sum(row['clicks'] for row in window)
    impressions = sum(row['impressions'] for row in window)
    return dict(start=start, end=end, days=len(window), clicks=clicks, impressions=impressions,
                position=sum(row['position'] * row['impressions'] for row in window) / impressions if impressions else None,
                ctr=clicks / impressions if impressions else None)


def load_backup(db):
    snapshots = db.execute('''
        select window_start, window_end, captured_at, source, rows as row_count, clicks, impressions
        from metric_snapshots order by window_start, window_end
    ''').fetchall()
    pages = db.execute('''
        select s.window_start, s.window_end, p.url, p.sku, p.clicks, p.impressions, p.position
        from metric_page_rows p join metric_snapshots s on s.id = p.snapshot_id
        order by s.window_start, s.window_end, p.url
    ''').fetchall()
    counts = Counter((row['window_start'], row['window_end']) for row in pages)
    if len(pages) != db.execute('select count(*) from metric_page_rows').fetchone()[0]:
        raise ValueError('Page rows without a matching measurement window')
    if any(counts[row['window_start'], row['window_end']] != row['row_count'] for row in snapshots):
        raise ValueError('Measurement window row counts do not match')

    comparisons = []
    for row in db.execute('select page, query, event_day, daily_rows from gsc_query_comparisons'):
        matches = db.execute('''
            select distinct sku from work_events
            where url = ? and substr(at, 1, 10) = ? and reaches_store = 1 and sku is not null
        ''', (row['page'], row['event_day'])).fetchall()
        if len(matches) != 1:
            raise ValueError('A saved query comparison has no unique product match')
        day = date.fromisoformat(row['event_day'])
        daily = json.loads(row['daily_rows'])
        measurement = dict(event_day=row['event_day'],
                           before=period(daily, day - timedelta(days=7), day - timedelta(days=1)),
                           after=period(daily, day + timedelta(days=1), day + timedelta(days=7)))
        comparisons.append(dict(sku=matches[0]['sku'], query=row['query'], event_day=row['event_day'],
                                measurement=measurement))
    if len({(row['sku'], row['query'], row['event_day']) for row in comparisons}) != len(comparisons):
        raise ValueError('Multiple saved comparisons share the same destination key')
    events = []
    occurrences = Counter()
    for row in db.execute('''
        select at as occurred_at, sku, url, kind, reaches_store, payload_json
        from work_events order by id
    '''):
        event = dict(row)
        event['reaches_store'] = bool(event['reaches_store'])
        payload = event.pop('payload_json')
        event['payload'] = json.loads(payload) if payload is not None else None
        identity = json.dumps(event, sort_keys=True, ensure_ascii=False, allow_nan=False)
        fingerprint = hashlib.sha256(identity.encode()).hexdigest()
        occurrences[fingerprint] += 1
        event['event_key'] = f"backup:{fingerprint}:{occurrences[fingerprint]}"
        events.append(event)
    return [list(map(dict, snapshots)), list(map(dict, pages)), comparisons, events]


def insert_sql(workspace, table, definition, keys, rows):
    columns = ', '.join(field.split(' ', 1)[0] for field in definition.split(', '))
    payload = json.dumps(rows, ensure_ascii=False, allow_nan=False, separators=(',', ':')).replace("'", "''")
    return f'''
create temporary table import_{table} on commit drop as
select '{workspace}'::uuid as workspace_id, data.*
from jsonb_to_recordset('{payload}'::jsonb) as data({definition});
insert into public.{table} (workspace_id, {columns})
select workspace_id, {columns} from import_{table}
on conflict (workspace_id, {keys}) do nothing;
do $$ begin
  if exists (
    select workspace_id, {columns} from import_{table}
    except
    select workspace_id, {columns} from public.{table} where workspace_id = '{workspace}'::uuid
  ) then
    raise exception 'Existing data differs in {table}; rolled back';
  end if;
end $$;
'''


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('backup', type=Path)
    parser.add_argument('--workspace', type=UUID)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    if bool(args.workspace) != bool(args.output):
        parser.error('--workspace and --output must be provided together')
    with sqlite3.connect(args.backup.resolve().as_uri() + '?mode=ro', uri=True) as db:
        db.row_factory = sqlite3.Row
        db.execute('begin')
        snapshots, pages, comparisons, events = load_backup(db)
    print(f'{len(snapshots)} snapshots, {len(pages)} page rows, {len(comparisons)} query comparisons, '
          f'{len(events)} work events')
    if args.output:
        with args.output.open('x', encoding='utf-8') as sql:
            sql.write('begin;\nset local standard_conforming_strings = on;\n')
            sql.write(insert_sql(args.workspace, 'team_gsc_snapshots',
                'window_start date, window_end date, captured_at timestamp, source text, row_count integer, clicks double precision, impressions double precision',
                'window_start, window_end', snapshots))
            sql.write(insert_sql(args.workspace, 'team_gsc_page_rows',
                'window_start date, window_end date, url text, sku text, clicks double precision, impressions double precision, position double precision',
                'window_start, window_end, url', pages))
            sql.write(insert_sql(args.workspace, 'team_gsc_comparisons',
                'sku text, query text, event_day date, measurement jsonb', 'sku, query, event_day', comparisons))
            sql.write(insert_sql(args.workspace, 'team_seo_work_events',
                'event_key text, occurred_at timestamp, sku text, url text, kind text, reaches_store boolean, payload jsonb',
                'event_key', events))
            sql.write('\ncommit;\n')


if __name__ == '__main__':
    main()
