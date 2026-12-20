// The site's own build settings, without copying public/: build.sh brings over only what has changed.
import { mergeConfig } from 'vite';
import base from '../vite.config.ts';
export default mergeConfig(base, { build: { copyPublicDir: false } });
