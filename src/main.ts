import './styles.css';
import { initializeAds } from './components/ad-slot';
import { initializeTheme } from './components/site-chrome';
import { WorkspaceController } from './components/workspace';

initializeTheme();
initializeAds();
document
  .querySelectorAll<HTMLElement>('[data-workspace]')
  .forEach((element) => new WorkspaceController(element));
