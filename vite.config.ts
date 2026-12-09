import { devvit } from '@devvit/start/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset URLs so the post iframe can load the script and stylesheet
  // from the same directory as index.html.
  base: './',
  plugins: [devvit()],
});
