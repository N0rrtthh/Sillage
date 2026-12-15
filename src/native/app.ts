import { App } from '@capacitor/app';

/** Android back button: close an open sheet first, then go back, then leave the app. */
export function start(): void {
  void App.addListener('backButton', ({ canGoBack }) => {
    const open = document.querySelectorAll<HTMLDialogElement>('dialog[open]');
    const top = open[open.length - 1];
    if (top)
      top.close(); // the Sheet's close handler updates React state
    else if (canGoBack) window.history.back();
    else void App.minimizeApp();
  });
}
