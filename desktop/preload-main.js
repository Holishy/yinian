/* ============================================================
 * preload-main —— 主应用窗口专用的极小桥 window.app
 *
 * 主窗口里网页靠 window.app.isApp 判断"我是不是跑在桌面应用里"，
 * 并可用 window.app.toggleMini() 一键唤起/收起悬浮小窗（直连 IPC，
 * 不经过浏览器、不弹系统确认框）。
 *
 * 小窗那边用 preload.js（window.sj），两者互不干扰。
 * 用 contextBridge（不放开 nodeIntegration），页面只能调这几个方法。
 * ============================================================ */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('app', {
  isApp: true,
  toggleMini: () => ipcRenderer.send('app:toggle-mini')
});
