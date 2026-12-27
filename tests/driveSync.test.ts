import { describe, expect, it } from 'vitest';
import { Customer, CustomerStatus, InteractionType } from '../types';
import { Drive, DriveError, DriveFile } from '../lib/drive';
import { BACKUPS_KEPT, DriveBase, syncWithDrive } from '../lib/driveSync';
import { exportJSON, readCustomers } from '../lib/storage';
import { mergeRemote, snapshotOf } from '../lib/sync';

const TODAY = '2026-12-25';
const make = (id: string, over: Partial<Customer> = {}): Customer => ({
  id, name: id, company: 'C', email: '', status: CustomerStatus.LEAD, lastContact: '2026-12-01', interactions: [], ...over,
});
const note = (id: string) => ({ id, type: InteractionType.NOTE, date: '2026-12-01', summary: id });

class FakeDrive implements Drive {
  files: (DriveFile & { kind: string; content: string })[] = [];
  n = 0;
  calls: string[] = [];
  beforeWrite?: () => void;
  private add(kind: string, name: string, content: string, folder?: string) {
    const f = { id: `f${++this.n}`, name, ...(folder ? { parents: [folder] } : {}), headRevisionId: `r${++this.n}`, kind, content };
    this.files.push(f);
    return f;
  }
  async user() { return { name: '', photo: '', id: 'u', email: 'u@example.com' }; }
  async get(id: string) { this.calls.push('get'); const hook = this.beforeWrite; this.beforeWrite = undefined; hook?.(); const f = this.files.find(x => x.id === id && !x.trashed); return f ? { ...f } : null; }
  async list(kind: string) { return this.files.filter(f => f.kind === kind && !f.trashed).map(f => ({ ...f })); }
  async read(id: string) { this.calls.push('read'); return this.files.find(f => f.id === id)!.content; }
  async createFolder(name: string, kind = 'folder', parent?: string) { return this.add(kind, name, '', parent).id; }
  async createPhoto(name: string) { return { ...this.add('card', name, '') }; }
  async create(name: string, _folder: string, content: string) { return { ...this.add('customers', name, content) }; }
  async write(id: string, content: string) { this.calls.push('write'); const f = this.files.find(x => x.id === id)!; f.content = content; f.headRevisionId = `r${++this.n}`; return { ...f }; }
  async backup(id: string, name: string, folder?: string) { this.add('backup', name, this.files.find(f => f.id === id)!.content, folder); }
  async move(id: string, from: string, to: string) { const f = this.files.find(x => x.id === id)!; f.parents = [...(f.parents ?? []).filter(p => p !== from), to]; }
  async noteAiUse() {}
  async rename(id: string, name: string) { this.calls.push('rename'); this.files.find(f => f.id === id)!.name = name; }
  async trash(id: string) { this.files.find(f => f.id === id)!.trashed = true; }
  async untrash(id: string) { this.files.find(f => f.id === id)!.trashed = false; }
  async createDocument(): Promise<never> { throw new Error('not used'); }
  get main() { return this.files.find(f => f.kind === 'customers' && !f.trashed)!; }
  get stored() { return readCustomers(this.main.content)!.customers; }
}

/** A browser that remembers its common past with the file. */
class Device {
  base: DriveBase | null = null; fileId?: string; backupDay?: string;
  constructor(private drive: Drive, public list: Customer[]) {}
  async sync(today = TODAY) {
    const r = await syncWithDrive(this.drive, { fileId: this.fileId, base: this.base, local: this.list, today, backupDay: this.backupDay });
    this.base = r.base; this.fileId = r.file.id; this.backupDay = r.backupDay; this.list = r.base.customers;
  }
}

describe('Drive sync', () => {
  it('creates the file, and a new device reads it', async () => {
    const drive = new FakeDrive();
    const a = new Device(drive, [make('x')]);
    await a.sync();
    expect(drive.main.name).toBe('PulseCRM AI 客戶資料.json');
    const b = new Device(drive, []);
    await b.sync();
    expect(b.list).toEqual([make('x')]);
    expect(drive.files.filter(f => f.kind === 'customers')).toHaveLength(1);
  });

  it('renames files from before the product was renamed, once, but not a name the user chose', async () => {
    const drive = new FakeDrive();
    const a = new Device(drive, [make('x')]);
    await a.sync();
    await drive.backup(drive.main.id, 'Pulse CRM 備份 2026-12-20.json');
    const folder = drive.files.find(f => f.kind === 'folder')!;
    folder.name = 'Pulse CRM';
    drive.main.name = 'Pulse CRM 客戶資料.json';
    const rename = drive.rename.bind(drive);
    drive.rename = async () => { throw new DriveError('other'); };
    await a.sync(); // still syncs when renaming fails
    drive.rename = rename;
    await a.sync();
    expect(drive.files.map(f => f.name).sort()).toEqual(['PulseCRM AI', 'PulseCRM AI 備份 2026-12-20.json', 'PulseCRM AI 客戶資料.json']);
    expect(drive.stored).toEqual([make('x')]);
    drive.main.name = 'My customers.json';
    drive.calls = [];
    await a.sync();
    expect(drive.calls).toEqual(['get']);
    expect(drive.main.name).toBe('My customers.json');
  });

  it('only checks the file when nothing changed', async () => {
    const drive = new FakeDrive();
    const a = new Device(drive, [make('x')]);
    await a.sync();
    drive.calls = [];
    await a.sync();
    expect(drive.calls).toEqual(['get']);
  });

  it('keeps edits from two devices, also to the same customer', async () => {
    const drive = new FakeDrive();
    const a = new Device(drive, [make('x', { interactions: [note('old')] }), make('gone')]);
    await a.sync();
    const b = new Device(drive, []);
    await b.sync();
    a.list = [{ ...a.list[0], name: 'renamed', interactions: [note('from a'), note('old')] }]; // and deletes 'gone'
    b.list = [make('new'), { ...b.list[0], dealValue: 5, interactions: [note('from b'), note('old')] }, b.list[1]];
    await a.sync(); await b.sync(); await a.sync();
    expect(a.list).toEqual(b.list);
    expect(a.list.map(c => c.id)).toEqual(['new', 'x']);
    expect(a.list[1]).toMatchObject({ name: 'renamed', dealValue: 5 });
    expect(a.list[1].interactions.map(i => i.id)).toEqual(['from b', 'from a', 'old']);
  });

  it('merges a save by another device that lands just before its own', async () => {
    const drive = new FakeDrive();
    const a = new Device(drive, [make('x')]);
    await a.sync();
    a.list = [{ ...a.list[0], name: 'mine' }];
    const original = drive.get.bind(drive);
    let gets = 0;
    drive.get = async id => {
      if (++gets === 2) await drive.write(id, exportJSON([make('theirs'), make('x')]));
      return original(id);
    };
    await a.sync();
    expect(drive.stored.map(c => c.name)).toEqual(['theirs', 'mine']);
  });

  it('never writes over a file it cannot fully read', async () => {
    const drive = new FakeDrive();
    const a = new Device(drive, [make('x')]);
    await a.sync();
    for (const bad of ['', '{"customers": [{"id": 1}]}', '{"version": 2, "customers": []}']) {
      await drive.write(drive.main.id, bad);
      a.list = [make('x', { name: 'edit' })];
      await expect(a.sync()).rejects.toMatchObject({ problem: 'unreadable' });
      expect(drive.main.content).toBe(bad);
    }
  });

  it('backs up once a day before the first change, and keeps the latest copies', async () => {
    const drive = new FakeDrive();
    const a = new Device(drive, [make('x', { name: 'v0' })]);
    await a.sync();
    for (let day = 1; day <= 20; day++) for (const half of ['am', 'pm']) {
      a.list = [{ ...a.list[0], name: `${day} ${half}` }];
      await a.sync(`2027-01-${String(day).padStart(2, '0')}`);
    }
    const backups = await drive.list('backup');
    expect(backups).toHaveLength(BACKUPS_KEPT);
    expect(backups.at(-1)!.name).toBe('PulseCRM AI 備份 2027-01-20.json');
    expect(drive.files.find(f => f.id === backups.at(-1)!.id)!.content).toContain('19 pm');
  });

  it('keeps backups in their own folder, and moves older ones there', async () => {
    const drive = new FakeDrive();
    const a = new Device(drive, [make('x')]);
    await a.sync('2026-12-20');
    const main = drive.files.find(f => f.kind === 'folder')!.id;
    await drive.backup(drive.main.id, 'PulseCRM AI 備份 2026-12-19.json', main);
    await drive.backup(drive.main.id, 'PulseCRM AI 備份 2026-12-18.json', 'elsewhere');
    a.list = [make('x', { name: 'edit' })];
    const move = drive.move.bind(drive);
    drive.move = async () => { throw new DriveError('other'); };
    await a.sync('2026-12-20'); // the edit is saved even so
    expect(drive.stored[0].name).toBe('edit');
    drive.move = move;
    a.list = [make('x', { name: 'again' })];
    await a.sync('2026-12-20');
    const folders = drive.files.filter(f => f.kind === 'backups');
    expect(folders).toMatchObject([{ name: '備份', parents: [main] }]);
    const where = Object.fromEntries((await drive.list('backup')).map(b => [b.name.slice(-15, -5), b.parents]));
    expect(where).toEqual({ '2026-12-18': ['elsewhere'], '2026-12-19': [folders[0].id], '2026-12-20': [folders[0].id] });
  });

  it('saves even when the backup fails, and recreates a deleted file', async () => {
    const drive = new FakeDrive();
    const a = new Device(drive, [make('x')]);
    await a.sync();
    drive.backup = async () => { throw new DriveError('other'); };
    a.list = [make('x', { name: 'edit' })];
    await a.sync();
    expect(drive.stored[0].name).toBe('edit');
    drive.main.trashed = true;
    await a.sync();
    expect(drive.stored[0].name).toBe('edit');
  });
});

describe('merging one customer', () => {
  it('with no common past keeps the stored fields and everything both sides recorded', () => {
    const mine = make('x', { name: 'mine', email: 'a@x.com', interactions: [note('m')], lastContact: '2026-12-20' });
    const [merged] = mergeRemote(snapshotOf([]), [mine], [make('x', { name: 'stored', interactions: [note('s')] })]);
    expect(merged).toMatchObject({ name: 'stored', lastContact: '2026-12-20' });
    expect(merged.interactions.map(i => i.id)).toEqual(['m', 's']);
  });

  it('respects a cleared field and a removed item', () => {
    const was = make('x', { nextAction: { description: 'n', dueDate: TODAY }, interactions: [note('1'), note('2')] });
    const { nextAction: _cleared, ...rest } = was;
    const [merged] = mergeRemote(snapshotOf([was]), [{ ...rest, interactions: [note('2')] }], [{ ...was, name: 'new name' }]);
    expect(merged.nextAction).toBeUndefined();
    expect(merged.name).toBe('new name');
    expect(merged.interactions.map(i => i.id)).toEqual(['2']);
  });
});

describe('merging a list that is empty on one side', () => {
  const who = (...list: string[]) => make('c', { interactions: list.map(note) });
  const ids = (base: Customer[], mine: Customer, theirs: Customer) => mergeRemote(snapshotOf(base), [mine], [theirs])[0].interactions.map(i => i.id);

  it('keeps the first entry made here when the first sync was cut off before a common past was stored', () => {
    expect(ids([], who('new'), who())).toEqual(['new']);
  });
  it('keeps what another device added after everything was deleted here', () => {
    expect(ids([who('a')], who(), who('a', 'b'))).toEqual(['b']);
  });
  it('keeps a deletion made elsewhere next to an addition made here', () => {
    expect(ids([who('a')], who('b', 'a'), who())).toEqual(['b']);
  });
});
