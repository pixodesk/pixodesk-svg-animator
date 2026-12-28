import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const standIn = (file: string): string => here("./test/standIns/" + file);

export default defineConfig({
    // The component beside the web player (`test/`) runs on stand-ins; nothing in `src/**/*.test.ts` imports these.
    resolve: {
        alias: [
            { find: /^react-native$/, replacement: standIn("reactNative.ts") },
            { find: /^react-native-reanimated$/, replacement: standIn("reanimated.ts") },
            { find: /^react-native-svg$/, replacement: standIn("reactNativeSvg.ts") },
            // one React for the page: the React component beside it is built on a newer one of its own
            { find: /^react$/, replacement: here("./node_modules/react/index.js") },
            { find: /^react\/jsx-runtime$/, replacement: here("./node_modules/react/jsx-runtime.js") },
            { find: /^react-dom$/, replacement: here("./node_modules/react-dom/index.js") },
            { find: /^react-dom\/client$/, replacement: here("./node_modules/react-dom/client.js") },
        ],
    },
    test: {
        // `src/`: pure-module tests only (track compiler, prop mapping) — Node environment, the tested modules must not
        // touch DOM or React Native. `test/`: how the component PLAYS, in jsdom. How it draws is validated in the Expo
        // example app.
        environment: "node",
        include: ["src/**/*.test.ts", "test/**/*.test.tsx"],
    },
});
