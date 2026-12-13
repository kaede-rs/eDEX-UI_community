// ws ships no types; only the server surface terminalServer uses
// is declared (same pattern as bridge/mime-types.d.ts).
declare module "ws" {
    import type { IncomingMessage } from "node:http";

    export class WebSocket {
        on(event: "close", listener: (code: number, reason: Buffer) => void): void;
        on(event: "message", listener: (msg: Buffer) => void): void;
        send(data: string): void;
        terminate(): void;
    }

    export interface VerifyClientInfo {
        req: IncomingMessage;
    }

    export interface WebSocketServerOptions {
        host: string;
        port: number;
        clientTracking: boolean;
        maxPayload: number;
        handleProtocols: () => string;
        verifyClient: (info: VerifyClientInfo) => boolean;
    }

    export class WebSocketServer {
        constructor(options: WebSocketServerOptions);
        clients: Set<WebSocket>;
        once(event: "listening", listener: () => void): void;
        on(event: "error", listener: (err: Error) => void): void;
        on(event: "connection", listener: (ws: WebSocket) => void): void;
        close(): void;
    }
}
