const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs/promises');

// Keep Electron lightweight: reduce background overhead & renderer footprint
app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling,MediaSessionService');

let mainWindow = null;

function createWindow() {
    const win = new BrowserWindow({
        width: 1360,
        height: 880,
        minWidth: 960,
        minHeight: 620,
        icon: app.isPackaged
            ? path.join(__dirname, '../dist/feder-notes.ico')
            : path.join(__dirname, '../public/feder-notes.ico'),
        titleBarStyle: 'hidden',
        titleBarOverlay: {
            color: 'rgba(0, 0, 0, 0)',
            symbolColor: '#74b1be',
            height: 30,
        },
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
            backgroundThrottling: true,
            spellcheck: false,
        },
    });

    mainWindow = win;
    win.setMenu(null);

    const devUrl = process.env.VITE_DEV_SERVER_URL;
    if (devUrl) {
        win.loadURL(devUrl);
    } else if (!app.isPackaged) {
        win.loadURL('http://localhost:5174');
    } else {
        win.loadFile(path.join(__dirname, '../dist/index.html'));
    }

    win.on('closed', () => {
        if (mainWindow === win) mainWindow = null;
    });

    // Support Ctrl+Shift+I in dev for debugging without keeping DevTools open by default
    win.webContents.on('before-input-event', (event, input) => {
        if (input.control && input.shift && input.key.toLowerCase() === 'i' && input.type === 'keyDown') {
            win.webContents.toggleDevTools();
            event.preventDefault();
        }
    });
}

// ---------- File & PDF Dialog IPC Handlers ----------

ipcMain.handle('dialog:openPdf', async (event, { multiple = true } = {}) => {
    const parentWin = BrowserWindow.fromWebContents(event.sender);
    const properties = ['openFile'];
    if (multiple) properties.push('multiSelections');

    const { canceled, filePaths } = await dialog.showOpenDialog(parentWin, {
        title: 'Open PDF Document',
        properties,
        filters: [
            { name: 'PDF & Feder Notes', extensions: ['pdf', 'fnotes', 'json'] },
            { name: 'PDF Documents', extensions: ['pdf'] },
            { name: 'All Files', extensions: ['*'] },
        ],
    });
    if (canceled || !filePaths.length) return [];
    return filePaths;
});

ipcMain.handle('dialog:openImage', async (event) => {
    const parentWin = BrowserWindow.fromWebContents(event.sender);
    const { canceled, filePaths } = await dialog.showOpenDialog(parentWin, {
        title: 'Insert Image',
        properties: ['openFile'],
        filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    });
    if (canceled || !filePaths.length) return null;
    return filePaths[0];
});

ipcMain.handle('dialog:savePdf', async (event, { defaultPath } = {}) => {
    const parentWin = BrowserWindow.fromWebContents(event.sender);
    const { canceled, filePath } = await dialog.showSaveDialog(parentWin, {
        title: 'Save Compiled PDF',
        defaultPath: defaultPath || 'annotated.pdf',
        filters: [{ name: 'PDF Documents', extensions: ['pdf'] }],
    });
    if (canceled || !filePath) return null;
    return filePath;
});

ipcMain.handle('dialog:saveMarkdown', async (event, { defaultPath } = {}) => {
    const parentWin = BrowserWindow.fromWebContents(event.sender);
    const { canceled, filePath } = await dialog.showSaveDialog(parentWin, {
        title: 'Export Notes to Markdown (Feder Docs)',
        defaultPath: defaultPath || 'notes.md',
        filters: [{ name: 'Markdown Files', extensions: ['md'] }],
    });
    if (canceled || !filePath) return null;
    return filePath;
});

ipcMain.handle('dialog:saveWorkspace', async (event, { defaultPath } = {}) => {
    const parentWin = BrowserWindow.fromWebContents(event.sender);
    const { canceled, filePath } = await dialog.showSaveDialog(parentWin, {
        title: 'Save Feder Notes Workspace',
        defaultPath: defaultPath || 'workspace.fnotes.json',
        filters: [{ name: 'Feder Notes Workspace', extensions: ['json', 'fnotes'] }],
    });
    if (canceled || !filePath) return null;
    return filePath;
});

ipcMain.handle('dialog:openDirectory', async (event) => {
    const parentWin = BrowserWindow.fromWebContents(event.sender);
    const { canceled, filePaths } = await dialog.showOpenDialog(parentWin, {
        title: 'Select Output Folder',
        properties: ['openDirectory'],
    });
    if (canceled || !filePaths.length) return null;
    return filePaths[0];
});

// ---------- File System IPC Handlers ----------

ipcMain.handle('fs:readFileBuffer', async (_, filePath) => {
    const buffer = await fs.readFile(filePath);
    return buffer;
});

ipcMain.handle('fs:readText', async (_, filePath) => {
    return await fs.readFile(filePath, 'utf-8');
});

ipcMain.handle('fs:exists', async (_, filePath) => {
    try {
        await fs.access(filePath);
        return true;
    } catch {
        return false;
    }
});

ipcMain.handle('fs:writeFileBuffer', async (_, { filePath, data }) => {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    await fs.writeFile(filePath, buf);
    return { success: true, filePath, bytes: buf.byteLength };
});

ipcMain.handle('fs:writeText', async (_, { filePath, text }) => {
    await fs.writeFile(filePath, text, 'utf-8');
    return { success: true, filePath };
});

ipcMain.handle('fs:stat', async (_, filePath) => {
    const st = await fs.stat(filePath);
    return { size: st.size, mtimeMs: st.mtimeMs, isFile: st.isFile() };
});

// ---------- App & Shell Handlers ----------

ipcMain.handle('app:getVersion', () => app.getVersion());

ipcMain.handle('app:getMemoryUsage', () => {
    const mem = process.memoryUsage();
    return { rssMB: Math.round(mem.rss / 1048576), heapMB: Math.round(mem.heapUsed / 1048576) };
});

ipcMain.handle('shell:openExternal', async (_, url) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
        await shell.openExternal(url);
    }
});

ipcMain.handle('shell:showItemInFolder', (_, filePath) => {
    if (filePath) shell.showItemInFolder(filePath);
});

// ---------- Single Instance Lifecycle ----------

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
    app.quit();
} else {
    app.on('second-instance', () => {
        if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.focus();
        }
    });

    app.whenReady().then(() => {
        createWindow();
        app.on('activate', () => {
            if (BrowserWindow.getAllWindows().length === 0) createWindow();
        });
    });

    app.on('window-all-closed', () => {
        if (process.platform !== 'darwin') app.quit();
    });
}
