import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { TipProvider } from "./ui/Tip";
import { initScale } from "./uiScale";
import { initTheme } from "./theme";
import { TABLE_FX_SPEED, setFxSpeed } from "./fx/stage";
import { loadArt } from "./art";
import { initSound } from "./sound";
import { initMusic } from "./music";
import "./styles/tokens.css";
import "./styles.css";

initScale(); // interface size (Settings): before the first paint
initTheme(); // dark or light (Settings)
setFxSpeed(TABLE_FX_SPEED); // table animations: slow enough to follow (the server waits for them)
void loadArt(); // which card/hero images exist (built-in ink art otherwise)
initSound(); // table sounds start on the first click or key press (browser rule)
initMusic(); // background music, if this player has picked a track

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TipProvider>
      <App />
    </TipProvider>
  </StrictMode>,
);
