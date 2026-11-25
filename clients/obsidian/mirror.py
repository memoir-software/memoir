"""Keep a plain Obsidian copy of every memory's current pages in one chosen folder.

Each memory has its own subfolder, so a link into another exported memory is an
ordinary Obsidian link (#282)."""
from __future__ import annotations
import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path
import fcntl
import os
import sys
from tempfile import NamedTemporaryFile

# Hidden so Obsidian lists only memory pages. Older menus used the visible name.
MARKER, OLD_MARKER = '.memoir-menu.json', 'Memoir-monitor.json'
CURRENT = 9007199254740991
# ECMAScript's \s/trim set differs from Python's (notably FEFF and U+0085).
JS_SPACE = r'[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]'
WIKI_LINK = re.compile(r'(→' + JS_SPACE + r'*)?\[\[([^\]]+)\]\]')


def wiki_links(body, retained_links):
    """Match next/src/wiki-links.ts's bounded code scanner and binding positions.

    Inline code and top-level fences stay literal. Nested containers and indented
    code are outside this scanner, just as they are in the engine.
    """
    def mask(text):
        return re.sub(r'[^\r\n]', ' ', text)

    def inline(text):
        runs = list(re.finditer(r'`+', text))
        spans, i = [], 0
        while i < len(runs):
            start, slashes = runs[i].start(), 0
            while start - slashes > 0 and text[start - slashes - 1] == '\\':
                slashes += 1
            if slashes % 2:
                i += 1
                continue
            j = i + 1
            while j < len(runs) and len(runs[j][0]) != len(runs[i][0]):
                j += 1
            if j < len(runs):
                spans.append((start, runs[j].end()))
                i = j
            i += 1
        for start, end in reversed(spans):
            text = text[:start] + mask(text[start:end]) + text[end:]
        return text

    fence, masked, prose = '', [], []

    def flush():
        masked.append(inline(''.join(prose)))
        prose.clear()

    for line in re.split(r'(?<=\n)', body):
        candidate = re.match(r'^ {0,3}(`{3,}|~{3,})([^\r\n]*)', line)
        if fence:
            masked.append(mask(line))
            if (candidate and candidate[1][0] == fence[0] and len(candidate[1]) >= len(fence)
                    and re.fullmatch(r'[ \t]*', candidate[2])):
                fence = ''
            continue
        if candidate and (candidate[1][0] != '`' or '`' not in candidate[2]):
            flush()
            fence = candidate[1]
            masked.append(mask(line))
            continue
        if re.fullmatch(JS_SPACE + '*', line) or re.match(r'^ {0,3}(?:(?:-[ \t]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,}|=+|-+)[ \t]*\r?\n?$', line):
            flush()
            masked.append(line)
            continue
        if re.match(r'^ {0,3}(?:#{1,6}' + JS_SPACE + r'|>|[-+*]' + JS_SPACE + r'|[0-9]{1,9}[.)]' + JS_SPACE + ')', line):
            flush()
        prose.append(line)
        if re.match(r'^ {0,3}#{1,6}' + JS_SPACE, line):
            flush()
    flush()
    raw = list(WIKI_LINK.finditer(body))
    visible = []
    for match in WIKI_LINK.finditer(''.join(masked)):
        # Do not let an arrow consume masked examples in the gap before a link.
        start = match.start()
        if body[start:match.end()] != match[0]:
            start += match[0].index('[[')
        visible.append(WIKI_LINK.match(body, start))
    legacy = len(raw) == retained_links and len(raw) > len(visible)
    positions = {match.start(): i for i, match in enumerate(raw)}
    return [(match, positions.get(match.start(), -1) if legacy else i)
            for i, match in enumerate(visible)]


def atomic_write(path, text):
    path = Path(path)
    temporary = None
    try:
        with NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent,
                                         prefix='.memoir-', delete=False) as output:
            temporary = Path(output.name)
            output.write(text)
            output.flush()
            os.fsync(output.fileno())
        temporary.replace(path)
    finally:
        if temporary is not None and temporary.exists():
            temporary.unlink()


def read_marker(root):
    for name in (MARKER, OLD_MARKER):
        marker = root / name
        if marker.is_symlink():
            raise ValueError('Refusing a linked export marker.')
        if marker.exists():
            try:
                data = json.loads(marker.read_text(encoding='utf-8'))
                data.get('memoir')
                return data
            except (OSError, ValueError, AttributeError):
                raise ValueError('This folder has an unreadable Memoir marker. Choose another folder.') from None
    return None


def validate_folder(folder, memoir):
    root = Path(folder).expanduser()
    if not root.is_absolute() or not root.is_dir():
        raise ValueError('Choose an existing folder for this memory.')
    for ancestor in [root, *root.parents]:
        if ancestor.is_symlink():
            raise ValueError('Choose a folder itself, rather than a symbolic link.')
    marker = read_marker(root)
    if marker is not None:
        if marker.get('memoir') != memoir:
            raise ValueError('This folder belongs to another memory. Choose a separate folder.')
    elif any(p.name not in {'.obsidian', '.DS_Store'} for p in root.iterdir()):
        raise ValueError('Choose an empty folder, or the folder previously used for this memory.')
    return root


def validate_root(folder):
    root = Path(folder).expanduser()
    if not root.is_absolute() or not root.is_dir():
        raise ValueError('Choose an existing folder for your memories.')
    for ancestor in [root, *root.parents]:
        if ancestor.is_symlink():
            raise ValueError('Choose a folder itself, rather than a symbolic link.')
    marker = read_marker(root)
    if marker is not None:
        if marker.get('kind') != 'memories':
            raise ValueError('This folder holds one memory from an earlier menu version. '
                             'Choose a new empty folder for all your memories; the earlier folder stays as it is.')
    elif any(p.name not in {'.obsidian', '.DS_Store'} for p in root.iterdir()):
        raise ValueError('Choose an empty folder, or the folder previously used for your memories.')
    return root


def folder_entry(root, name):
    if not isinstance(name, str) or name in ('', '.', '..') or Path(name).name != name:
        raise ValueError('Invalid memoir subfolder in the export marker. Choose another folder.')
    folder = root / name
    if folder.is_symlink():
        raise ValueError('Refusing a linked memoir subfolder.')
    return folder


def memory_folder(root, memoir, name):
    """The memory's subfolder: named after the memory on its first update, then kept."""
    marker = read_marker(root) or {'kind': 'memories', 'folders': {}}
    folders = marker['folders']
    if memoir not in folders:
        taken = {n.lower() for n in folders.values()} | {p.name.lower() for p in root.iterdir()}
        folders[memoir] = file_name(name, taken)
        atomic_write(root / MARKER, json.dumps(marker))
    folder = folder_entry(root, folders[memoir])
    folder.mkdir(mode=0o700, exist_ok=True)
    return validate_folder(folder, memoir)


def exported_pages(root, skip=()):
    """{page ID: 'Memory folder/Note'} for memories already copied into this folder."""
    found = {}
    for memoir, name in (read_marker(root) or {}).get('folders', {}).items():
        if memoir in skip:
            continue
        try:
            pages = (read_marker(folder_entry(root, name)) or {}).get('pages', {})
        except ValueError:
            continue
        found.update({page: f'{name}/{note}' for page, note in pages.items()})
    return found


def sha(data):
    return hashlib.sha256(data).hexdigest()


def file_name(title, taken):
    # Obsidian refuses these characters in note names; keep the rest readable.
    name = re.sub(r'\s*:\s*', ' - ', title)
    name = re.sub(r'[\\/*"<>|?#^\[\]]', '-', name)
    name = re.sub(r'\s+', ' ', name).strip(' .-') or 'Untitled'
    name = name[:120].rstrip(' .')
    candidate, n = name, 2
    while candidate.lower() in taken:
        candidate, n = f'{name} ({n})', n + 1
    taken.add(candidate.lower())
    return candidate


def current_views(snapshot):
    memoir = snapshot['memoir']
    if snapshot.get('format') == 'memoir-current-pages-1':
        views = {}
        current = [{'page': p, 'routes': {}} for p in snapshot['pages'] if p['memoir'] == memoir['id']]
    else:
        views = {v['key']: v for v in snapshot['navigation']['views']}
        current = [views[k] for k in snapshot['navigation']['current']
                   if k in views and views[k]['page']['memoir'] == memoir['id'] and not views[k].get('retired')]
    # The index first, so it keeps the plain name "Index" even if another page shares it.
    current.sort(key=lambda v: v['page']['id'] != memoir['index'])
    return views, current


def note_names(snapshot):
    """{page ID: note name} for the memory's current pages."""
    taken, names = set(), {}
    for v in current_views(snapshot)[1]:
        p = v['page']
        names[p['id']] = file_name('Index' if p['id'] == snapshot['memoir']['index'] else p['title'], taken)
    return names


def render(snapshot, folder='', linked=None):
    """Return {file name: Markdown} for the memory's current pages only.

    With `folder`, links name notes by their path in the shared folder, and a
    page listed in `linked` (another exported memory) is linked too."""
    views, current = current_views(snapshot)
    names, linked = note_names(snapshot), linked or {}
    titles = {v['page']['id']: v['page']['title'] for v in current}
    sources = {s['id']: s['data'].get('description', '') for s in snapshot.get('sources', [])}

    def note(target, label):
        label = re.sub(r'[\[\]|]', ' ', label)
        return f'[[{target}]]' if label == target else f'[[{target}|{label}]]'

    def link(page_id, view):
        if page_id in names:
            return note(f'{folder}/{names[page_id]}' if folder else names[page_id], titles[page_id])
        found = views.get(view['routes'].get(page_id, ''))
        if found:
            return f'{found["page"]["title"]} (in {found["memoirName"]})'
        destination = snapshot.get('destinations', {}).get(page_id)
        if destination and page_id in linked:
            return note(linked[page_id], destination['title'])
        if destination:
            return f'{destination["title"]} (in {destination["memoirName"]})'
        return '(a page in another memory)'

    def source(text):
        text = re.sub(r'\s+', ' ', text).strip()
        text = text if len(text) <= 220 else text[:217].rstrip() + '…'
        # Descriptions are plain text: a stray <tag> or backtick must not swallow the page's end.
        return 'Source: ' + re.sub(r'([\\`*_\[\]<>#|~$=])', r'\\\1', text)

    files = {}
    for v in current:
        p, parts, end = v['page'], [], 0
        for match, binding in wiki_links(p['body'], len(p['links'])):
            target = p['links'][binding]['target'] if 0 <= binding < len(p['links']) else None
            parts.extend([p['body'][end:match.start()],
                          (match[1] or '') + link(target, v) if target else match[0]])
            end = match.end()
        body = ''.join(parts) + p['body'][end:]
        body = re.sub(r'^(\[\^[^\]]+\]:[ \t]+)(s_[A-Za-z0-9_-]+)\s*$',
                      lambda m: m.group(1) + (source(sources[m.group(2)]) if sources.get(m.group(2)) else 'Retained source'),
                      body, flags=re.M)
        footer = []
        if p.get('parent'):
            footer.append('Up: ' + link(p['parent'], v))
        if p.get('requires'):
            footer.append('Read first: ' + ', '.join(link(r, v) for r in p['requires']))
        title = '' if names[p['id']] == p['title'] or p['id'] == snapshot['memoir']['index'] else f'# {p["title"]}\n\n'
        files[names[p['id']] + '.md'] = (title + body.strip() + '\n'
                                         + ('\n---\n' + '\n'.join(footer) + '\n' if footer else ''))
    return files


def publish_memory(root, snapshot, revision, linked):
    memoir = snapshot['memoir']['id']
    folder = memory_folder(root, memoir, snapshot['memoir']['name'])
    marker = read_marker(folder) or {'memoir': memoir}
    pages = render(snapshot, folder.name, linked)
    revision = snapshot.get('contentRevision', revision)
    owned = check_pages(folder, pages)
    future = {name: sha(text.encode()) for name, text in pages.items()}
    # Save the before and after digests first. A retry can recognize exactly
    # which files this writer replaced, even if the process stopped midway.
    atomic_write(folder / MARKER, json.dumps({**marker, 'files': owned, 'pending': future}))
    for name, text in pages.items():
        path = folder / name
        if not path.exists() or path.read_text(encoding='utf-8') != text:
            atomic_write(path, text)
    completed = datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z')
    record = {'memoir': memoir, 'revision': revision, 'completed': completed,
              'files': future,
              'pages': note_names(snapshot)}
    # Pages that no longer exist leave the folder, unless the user edited them.
    for name, digest in owned.items():
        path = folder / name
        if name not in pages and path.is_file() and not path.is_symlink() and sha(path.read_bytes()) == digest:
            path.unlink()
    atomic_write(folder / MARKER, json.dumps(record))
    return {'path': str(folder / 'Index.md'), 'memoir': memoir, 'revision': revision, 'completed': completed}


def home_note(root):
    """Refuse to overwrite a person's root index, including a changed generated one."""
    marker = read_marker(root) or {}
    home = marker.get('home', {})
    path = root / 'Index.md'
    if path.is_symlink() or (path.exists() and (not path.is_file() or sha(path.read_bytes()) not in (home.get('sha256'), home.get('pending')))):
        raise ValueError('The vault home Index was added or edited. Move or rename it before updating; it has been preserved.')
    return path


def publish_home(root, catalog, selected, completed=None):
    path = home_note(root)
    lines = ['Your memoirs, together in one vault. These are local reading copies; edits here do not change Memoir.', '']
    marker = read_marker(root) or {'kind': 'memories', 'folders': {}}
    for item in catalog:
        label = re.sub(r'[\[\]|\r\n]', ' ', item['name'])
        folder = marker.get('folders', {}).get(item['id'])
        exported = read_marker(folder_entry(root, folder)) if folder else None
        note = (exported or {}).get('pages', {}).get(item['index'])
        available = isinstance(note, str) and Path(note).name == note and (root / folder / (note + '.md')).is_file()
        status = '' if item['id'] in selected else ' — not tracked'
        if available:
            lines.append(f'- [[{folder}/{note}|{label}]]{status}')
        else:
            lines.append(f'- {label} — not downloaded' + status)
    text = '\n'.join(lines) + '\n'
    checksum = sha(text.encode())
    current = sha(path.read_bytes()) if path.exists() else None
    marker['home'] = {'file': path.name, 'sha256': current, 'pending': checksum}
    atomic_write(root / MARKER, json.dumps(marker))
    atomic_write(path, text)
    marker['home'] = {'file': path.name, 'sha256': checksum}
    if completed:
        marker['completed'] = completed
    atomic_write(root / MARKER, json.dumps(marker))
    return str(path)


def check_pages(folder, pages):
    marker = read_marker(folder) or {}
    old, pending = marker.get('files', {}), marker.get('pending', {})
    owned = {}
    for name in set(old) | set(pending) | set(pages):
        if not isinstance(name, str) or Path(name).name != name or not name.endswith('.md'):
            raise ValueError('Invalid generated filename in the export marker.')
        path = folder / name
        if not path.exists() and not path.is_symlink():
            continue
        if not path.is_symlink() and path.is_file():
            actual = sha(path.read_bytes())
            if actual in (old.get(name), pending.get(name)):
                owned[name] = actual
                continue
        if name in pages:
            raise ValueError(f'Not updated: you changed or added {Path(name).stem}. Move or rename that note; it has been preserved.')
    return owned


def update(root, snapshots, catalog, selected, complete):
    home_note(root)
    ready, errors = {}, []
    for snapshot in snapshots:
        memoir = snapshot['memoir']
        try:
            folder = memory_folder(root, memoir['id'], memoir['name'])
            check_pages(folder, render(snapshot, folder.name))
            ready[memoir['id']] = snapshot
        except (OSError, ValueError) as error:
            errors.append(str(error))
    linked = exported_pages(root, ready)
    for memoir, snapshot in ready.items():
        folder = memory_folder(root, memoir, snapshot['memoir']['name'])
        linked.update({page: f'{folder.name}/{note}' for page, note in note_names(snapshot).items()})
    results = []
    for snapshot in ready.values():
        try:
            results.append(publish_memory(root, snapshot, 0, linked))
        except (OSError, ValueError) as error:
            errors.append(str(error))
    if results and complete:
        publish_home(root, catalog, selected,
                     datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z') if not errors else None)
    return {'updated': len(results), 'errors': errors}


def main():
    packet = json.load(sys.stdin)
    root = validate_root(packet['vault'])
    descriptor = os.open(root, os.O_RDONLY)
    try:
        fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
        validate_root(root)
        result = update(root, packet['snapshots'], packet['catalog'], set(packet['selected']), packet['complete'])
    finally:
        os.close(descriptor)
    print(json.dumps(result))


if __name__ == '__main__':
    try:
        main()
    except BlockingIOError:
        sys.exit('Another export is updating this vault.')
    except (KeyError, TypeError, ValueError, OSError) as error:
        sys.exit('Obsidian export failed: ' + str(error))
