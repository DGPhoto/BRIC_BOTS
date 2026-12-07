"""Interactive content management. No deployment, Git writes, or secret handling."""
import json
import re
import shlex
import shutil
import subprocess
import sys
import uuid
from datetime import datetime
from pathlib import Path
import bots

ROOT = Path(__file__).resolve().parents[1]
BACKUPS = ROOT / '.bot-backups'
SUPPORTED = {'.pdf', '.docx', '.html', '.htm', '.md', '.txt'}


def ask(label, default=''):
    value = input(f'{label}' + (f' [{default}]' if default else '') + ': ').strip()
    return value or default


def choose():
    available = bots.list_bots()
    if not available:
        print('No bots yet. Choose Create first.')
        return None
    for i, bot in enumerate(available, 1):
        print(f'{i}. {bot.name} ({bot.id})')
    value = ask('Bot number')
    if not value.isdigit() or not 1 <= int(value) <= len(available):
        print('No bot selected.')
        return None
    return available[int(value)-1]


def archive(path):
    BACKUPS.mkdir(exist_ok=True)
    target = BACKUPS / (path.name + '-' + datetime.now().strftime('%Y%m%d-%H%M%S') + '-' + uuid.uuid4().hex[:8])
    shutil.copytree(path, target)
    return target


def change(bot, operation):
    backup = archive(bot.directory)
    try:
        operation()
        bots.index_bot(bots.load_bot(bot.id))
    except BaseException:
        shutil.rmtree(bot.directory)
        shutil.copytree(backup, bot.directory)
        raise
    print('Saved locally. The live website has NOT changed.')
    print(f'Local backup: {backup}')


def details(directory, creating=False):
    path = directory / 'bot.json'
    data = json.loads(path.read_text())
    for key, label in [('name', 'Display name'), ('description', 'Short description'), ('scope', 'Topics this bot may answer')]:
        data[key] = ask(label, '' if creating and key == 'scope' else data.get(key, ''))
        if not data[key]:
            raise ValueError(f'{label} is required.')
    if creating:
        print('New bots are public. Ask your administrator about restricted access.')
    instruction_path = directory / 'instructions.md'
    print('Current bot instructions:\n' + instruction_path.read_text())
    if ask('Replace bot-specific instructions? (y/N)', 'n').lower() == 'y':
        print('Enter instructions. Finish with a line containing only END.')
        lines = []
        while True:
            line = input()
            if line == 'END':
                break
            lines.append(line)
        if not '\n'.join(lines).strip():
            raise ValueError('Instructions cannot be empty.')
        instruction_path.write_text('\n'.join(lines) + '\n')
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')


def create():
    name = ask('Bot display name')
    default = re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')[:48]
    bot_id = ask('Short address name (lowercase, numbers, hyphens)', default)
    if not name or not re.fullmatch(r'[a-z0-9][a-z0-9-]{0,47}', bot_id):
        raise ValueError('Enter a name and a valid short address name.')
    path = bots.BOTS_DIR / bot_id
    if path.exists():
        raise ValueError('That address name already exists.')
    scope = ask('Topics this bot may answer')
    if not scope:
        raise ValueError('Topics are required.')
    subprocess.run([sys.executable, str(ROOT / 'scripts/bots.py'), 'create', bot_id, '--name', name, '--scope', scope], check=True)
    try:
        details(path)
        bots.index_bot(bots.load_bot(bot_id))
    except BaseException:
        shutil.rmtree(path)
        raise
    print(f'Created locally. After publication: /bots/{bot_id}')
    print('Next: choose Add a document. The live website has NOT changed.')


def add_document(bot):
    source = Path(ask('Full path to document (no surrounding quotes)')).expanduser().resolve()
    if not source.is_file() or source.suffix.lower() not in SUPPORTED:
        raise ValueError('Choose a PDF, DOCX, HTML, Markdown or TXT file.')
    if not any(text.strip() for _, text in bots.extract(source)):
        raise ValueError('No readable text found. Scanned PDFs need OCR first.')
    target = bot.directory / 'knowledge' / source.name
    if target.exists() and ask(f'Replace {source.name}? (y/N)', 'n').lower() != 'y':
        return
    url = ask('Original source URL (optional)')
    if source != target.resolve():
        shutil.copy2(source, target)
    manifest_path = bot.directory / 'sources.json'
    manifest = json.loads(manifest_path.read_text())
    manifest[source.name] = {'retrieved_at': datetime.now().date().isoformat()}
    if url:
        manifest[source.name]['url'] = url
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')


def remove_document(bot):
    files = sorted(p for p in (bot.directory / 'knowledge').iterdir() if p.is_file() and not p.name.startswith('.'))
    for i, path in enumerate(files, 1):
        print(f'{i}. {path.name}')
    value = ask('Document number to remove (Enter cancels)')
    if not value:
        return
    if not value.isdigit() or not 1 <= int(value) <= len(files):
        raise ValueError('Invalid document number.')
    path = files[int(value)-1]
    if ask(f'Remove {path.name}? (y/N)', 'n').lower() != 'y':
        return
    path.unlink()
    manifest_path = bot.directory / 'sources.json'
    manifest = json.loads(manifest_path.read_text())
    manifest.pop(path.name, None)
    manifest_path.write_text(json.dumps(manifest, indent=2) + '\n')


def remove(bot):
    print(f'Remove {bot.name} and its documents? Conversations in D1 are retained.')
    if ask(f'Type {bot.id} to confirm') != bot.id:
        print('Cancelled.')
        return
    backup = archive(bot.directory)
    shutil.rmtree(bot.directory)
    print(f'Removed locally. Backup: {backup}')
    print('The live website changes only after an administrator publishes.')


def restore():
    backups = sorted(BACKUPS.iterdir(), reverse=True) if BACKUPS.exists() else []
    for i, path in enumerate(backups, 1):
        print(f'{i}. {path.name}')
    value = ask('Backup number (Enter cancels)')
    if not value:
        return
    if not value.isdigit() or not 1 <= int(value) <= len(backups):
        raise ValueError('Invalid backup number.')
    source = backups[int(value)-1]
    # Recover the bot ID from the timestamped backup directory name.
    bot_id = source.name.rsplit('-', 3)[0]
    target = bots.BOTS_DIR / bot_id
    if target.exists():
        raise ValueError('A bot with this address already exists. Ask the administrator to restore it.')
    shutil.copytree(source, target)
    print('Restored locally. Ask the administrator to publish.')


def main():
    print('BRIC Bot Manager — changes are local until an administrator publishes them.')
    print('Only add documents approved for this PUBLIC repository.')
    while True:
        print('\n1 Create a bot\n2 Add or replace a document\n3 Remove a document\n4 Edit bot details and instructions\n5 Remove a bot\n6 Restore a removed bot\n7 List bots\n0 Exit')
        try:
            option = ask('Choose')
            if option == '0':
                break
            if option == '1':
                create()
            elif option == '6':
                restore()
            elif option == '7':
                for bot in bots.list_bots():
                    print(f'{bot.name}: /bots/{bot.id}')
            elif option in {'2', '3', '4', '5'}:
                bot = choose()
                if bot:
                    if option == '5':
                        remove(bot)
                    else:
                        action = {'2': add_document, '3': remove_document, '4': lambda b: details(b.directory)}[option]
                        change(bot, lambda: action(bot))
            else:
                print('Choose a number from the menu.')
        except (KeyboardInterrupt, EOFError):
            print('\nStopped. No publication was performed.')
            break
        except Exception as error:
            print(f'Could not complete the action: {error}')
    print('\nChanges are local. Ask your administrator to review and publish them.')
    print('If you are the maintainer, start with:')
    print('cd ' + shlex.quote(str(ROOT)))
    print('nvm use')
    print('npm test && npm run check:bundle')
    print('\nOnly after successful checks, review and stage:')
    print('git status')
    print('git add -A -- bots/')
    print('git --no-pager diff --cached --stat')
    print('\nAfter checking the staged summary, save and publish:')
    print('git commit -m "Update bots and knowledge bases" && git push origin main && npm run deploy')
    print('Skip manual deploy if Cloudflare automatic deployment is configured.')
    print('Push updates GitHub; deploy updates the website.')
    print('If a Git viewer opens, press q to close it. --no-pager avoids it.')
    print('See README.md: Save and publish after using the manager.')


if __name__ == '__main__':
    main()
