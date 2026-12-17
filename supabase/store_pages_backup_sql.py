"""Prepare an atomic import of the store page inventory from an SQLite backup."""

import argparse
from collections import Counter
from pathlib import Path
import sqlite3
from uuid import UUID

from gsc_backup_sql import insert_sql


def load_pages(db):
    pages = []
    for row in db.execute('''
        select kind, remote_id, slug, name, status, page_title, meta_description,
               target_keyword, showcase_content, draft_page_title, draft_meta_description,
               draft_target_keyword, draft_showcase, draft_model, draft_at, pushed_at
        from store_pages order by kind, remote_id
    '''):
        details = dict(row)
        for key, value in details.items():
            if value is None and key != 'showcase_content':
                details[key] = ''
        slug = details['slug'].lower()
        measured = db.execute('''
            select query, impressions, clicks from query_rows
            where lower(page) like ? or lower(page) like ? || '/'
            order by impressions desc, query limit 12
        ''', (f'%/{slug}', f'%/{slug}')).fetchall() if slug else []
        details.update(queries=[q[0] for q in measured], impressions=sum(q[1] for q in measured),
                       clicks=sum(q[2] for q in measured))
        pages.append(dict(kind=row['kind'], remote_id=row['remote_id'], details=details))
    return pages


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
        pages = load_pages(db)
    print(dict(Counter(row['kind'] for row in pages)))
    if args.output:
        with args.output.open('x', encoding='utf-8') as sql:
            sql.write('begin;\nset local standard_conforming_strings = on;\n')
            sql.write(insert_sql(args.workspace, 'team_store_pages',
                'kind text, remote_id bigint, details jsonb', 'kind, remote_id', pages))
            sql.write('\ncommit;\n')


if __name__ == '__main__':
    main()
