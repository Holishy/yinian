/* ============================================================
 * preload —— 给网页安全地暴露一个极小的桥 window.sj
 * 网页靠 window.sj 判断"我是不是跑在壳里"，并调用 expand/collapse。
 * 用 contextBridge（不放开 nodeIntegration），页面只能调用这几个方法。
 * ============================================================ */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sj', {
  isShell: true,
  expand:   () => ipcRenderer.send('sj:expand'),
  collapse: () => ipcRenderer.send('sj:collapse'),
  openMain: () => ipcRenderer.send('sj:open-main'),   // 双击小窗 → 唤出完整主窗口（v4.3）
  quit:     () => ipcRenderer.send('sj:quit'),
  resize:   (h) => ipcRenderer.send('sj:resize', h),
  // 订阅窗口状态变化（'expanded' | 'collapsed'）；返回取消订阅函数
  onState: (cb) => {
    const listener = (_e, s) => { try { cb(s); } catch (err) {} };
    ipcRenderer.on('sj:state', listener);
    return () => ipcRenderer.removeListener('sj:state', listener);
  }
});
