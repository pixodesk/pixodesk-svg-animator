import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const standIn = (file: string): string => fileURLToPath(new URL("./test/standIns/" + file, import.meta.url));

export default defineConfig({
    // The component beside the web player (`test/`) runs on stand-ins; nothing in `src/**/*.test.ts` imports these.
    resolve: {
        alias: [
            { find: /^react-native$/, replacement: standIn("reactNative.ts") },
            { find: /^react-native-reanimated$/, replacement: standIn("reanimated.ts") },
            { find: /^react-native-svg$/, replacement: standIn("reactNativeSvg.ts") },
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
