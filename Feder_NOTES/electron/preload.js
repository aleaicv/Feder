const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    isElectron: true,
    openPdfDialog: (opts) => ipcRenderer.invoke('dialog:openPdf', opts),
    openImageDialog: () => ipcRenderer.invoke('dialog:openImage'),
    savePdfDialog: (opts) => ipcRenderer.invoke('dialog:savePdf', opts),
    saveMarkdownDialog: (opts) => ipcRenderer.invoke('dialog:saveMarkdown', opts),
    saveWorkspaceDialog: (opts) => ipcRenderer.invoke('dialog:saveWorkspace', opts),
    openDirectory: () => ipcRenderer.invoke('dialog:openDirectory'),
    readFileBuffer: (filePath) => ipcRenderer.invoke('fs:readFileBuffer', filePath),
    readText: (filePath) => ipcRenderer.invoke('fs:readText', filePath),
    exists: (filePath) => ipcRenderer.invoke('fs:exists', filePath),
    writeFileBuffer: (filePath, data) => ipcRenderer.invoke('fs:writeFileBuffer', { filePath, data }),
    writeText: (filePath, text) => ipcRenderer.invoke('fs:writeText', { filePath, text }),
    stat: (filePath) => ipcRenderer.invoke('fs:stat', filePath),
    getVersion: () => ipcRenderer.invoke('app:getVersion'),
    getMemoryUsage: () => ipcRenderer.invoke('app:getMemoryUsage'),
    openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
    showItemInFolder: (filePath) => ipcRenderer.invoke('shell:showItemInFolder', filePath),
});
