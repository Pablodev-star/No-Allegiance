import '@fontsource/silkscreen/400.css';
import '@fontsource/silkscreen/700.css';
import '@fontsource/pixelify-sans/400.css';
import '@fontsource/pixelify-sans/700.css';
import '@fontsource/vt323/400.css';
import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import './styles/base.css';
import './styles/screens.css';
import './styles/hud.css';
import { App } from './App';
import { defaultAppearance } from './data/appearance';

const root = document.getElementById('app');
if (!root) throw new Error('#app root missing');

// Wait for the pixel fonts so the first frames never flash a fallback font.
const fontsReady = document.fonts?.ready ?? Promise.resolve();
void Promise.race([fontsReady, new Promise((r) => setTimeout(r, 1500))]).then(() => {
  const app = new App(root);
  app.start();
  if (import.meta.env.DEV) {
    // Debug handles for the browser console (development builds only).
    Object.assign(window, {
      app,
      /** Skips boot, menu, creator and intro, and drops straight into the game. */
      devQuickStart: () => {
        app.startNewGame(defaultAppearance());
        app.enterGame({ fresh: true });
      },
    });
  }
});
