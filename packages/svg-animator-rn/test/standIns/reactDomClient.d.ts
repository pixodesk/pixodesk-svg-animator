/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// The two calls the test makes — `@types/react-dom` for them alone is not worth a dependency.
declare module 'react-dom/client' {
    import type { ReactNode } from 'react';
    export function createRoot(container: Element): { render(node: ReactNode): void; unmount(): void };
}
