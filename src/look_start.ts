// Loaded in the page head: picks the theme's style sheets before anything is drawn, so that a restart of the page does not flash.
import { getLook, isDark, themeLinks, applyLook } from './look';
const look = getLook();
document.write(themeLinks(isDark(look)));
(window as any).ldLookBody = () => applyLook(look);
