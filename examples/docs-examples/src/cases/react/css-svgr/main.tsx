import { createRoot } from 'react-dom/client';
import { SvgCssAnimationPlayer } from '@pixodesk/svg-animator-react';
import AnimationSvg from '../../../fixtures/ball-css-manual.svg?react';   // vite-plugin-svgr

createRoot(document.getElementById('root')!).render(
  <SvgCssAnimationPlayer actions={[{ name: 'flow.start', triggers: [{ event: 'click' }] }, { name: 'flow.pause', triggers: [{ event: 'click' }] }]} className="stage">
    <AnimationSvg />
  </SvgCssAnimationPlayer>
);
