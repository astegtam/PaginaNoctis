const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const branding = require('../desktop/branding.cjs');
const project = path.resolve(__dirname, '..');

test('Start menu and taskbar share identity, icon and quoted launcher', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'pn brand '));
  t.after(() => fs.rmSync(temp, {recursive:true, force:true}));
  const launcher = path.join(temp, 'My Books', 'PaginaNoctis.exe');
  let details, shortcut;
  branding.registerWindowsShell({setAppDetails(d){details=d;}}, {
    writeShortcutLink(file, action, data) {
      assert.equal(path.basename(file),'Pagina Noctis.lnk');
      assert.equal(action, 'create');
      shortcut = data;
      return true;
    }
  }, temp, launcher);
  assert.equal(branding.appId, 'PaginaNoctis.Reader.Desktop');
  assert.equal(shortcut.appUserModelId, branding.appId);
  assert.equal(details.appId, branding.appId);
  assert.equal(details.relaunchDisplayName, 'Pagina Noctis');
  assert.equal(details.relaunchCommand, '"'+launcher+'"');
  assert.equal(shortcut.target, launcher);
  assert.equal(shortcut.icon, path.join(project,require('../versioninfo.json').IconPath));
  assert.equal(shortcut.icon, details.appIconPath);
  assert.equal(shortcut.iconIndex, 0);
  assert.equal(details.appIconIndex, 0);
});
test('all seven Windows icon sizes are PNGs and 256px matches both reader assets', () => {
  const ico = fs.readFileSync(path.join(project,require('../versioninfo.json').IconPath));
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 7);
  for(const [i,size] of [16,24,32,48,64,128,256].entries()) {
    const pos = 6 + 16*i;
    const offset = ico.readUInt32LE(pos+12);
    const png = ico.subarray(offset,offset+ico.readUInt32LE(pos+8));
    assert.equal(ico[pos] || 256, size);
    assert.equal(ico[pos+1] || 256, size);
    assert.equal(png.readUInt32BE(0),0x89504e47);
    assert.equal(png.readUInt32BE(16),size);
    assert.equal(png.readUInt32BE(20),size);
    if(size===256) for(const asset of ['desktop/icon.png','web/assets/icon.png'])
      assert.deepEqual(png,fs.readFileSync(path.join(project,asset)));
  }
});
