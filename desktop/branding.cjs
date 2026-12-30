const fs = require('node:fs');
const path = require('node:path');
const appId = fs.readFileSync(path.join(__dirname, 'app-id.txt'), 'utf8').trim();
const icon = path.join(__dirname, 'PaginaNoctis.ico');
const windowIcon = process.platform === 'win32' ? icon : path.join(__dirname, 'icon.png');
const name = 'Pagina Noctis';

function registerWindowsShell(reader, shell, appData, launcher) {
  // Always relaunch the verified Go launcher, including when pinned from the window.
  reader.setAppDetails({
    appId, appIconPath: icon, appIconIndex: 0,
    relaunchCommand: '"' + launcher + '"', relaunchDisplayName: name
  });
  const programs = path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs');
  try {
    fs.mkdirSync(programs, {recursive: true});
    const ok = shell.writeShortcutLink(path.join(programs, name + '.lnk'), 'create', {
      target: launcher, cwd: path.dirname(launcher), icon, iconIndex: 0,
      appUserModelId: appId, description: name
    });
    if (!ok) console.warn('Pagina Noctis could not update the Start menu shortcut.');
  } catch {
    // Managed profiles may have a read-only Start menu.
    console.warn('Pagina Noctis could not write to the Start menu.');
  }
}
module.exports = {appId, windowIcon, registerWindowsShell};
