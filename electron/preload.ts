import { contextBridge } from 'electron';

export interface LocalDoctorsDesktopBridge {
  isDesktop: true;
  platform: NodeJS.Platform;
}

const desktopBridge: LocalDoctorsDesktopBridge = {
  isDesktop: true,
  platform: process.platform,
};

contextBridge.exposeInMainWorld('localDoctorsDesktop', desktopBridge);
