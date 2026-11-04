export type Files = [
    "GameContainer",
    "GameOverlay",
    "GameState",
    "GameV2",
    "InputSection",
    "SpectatorView",
    "useCountdown",
    "useCurrentPlayer",
    "useGameState",
    "useJoinRoom",
    "usePlayerExit",
    "useRoomChannel",
    "useTypingDraft",
    "room",
    "word-submit",
][number];

export const LoggingMap: Record<Files, boolean> = {
    GameContainer: true,
    GameState: true,
    GameOverlay: true,
    GameV2: true,
    InputSection: true,
    SpectatorView: true,
    useCountdown: true,
    useCurrentPlayer: true,
    useGameState: true,
    useJoinRoom: true,
    usePlayerExit: true,
    useRoomChannel: true,
    useTypingDraft: true,
    room: true,
    "word-submit": true,
} as const;

export const LoggingEnv: "dev" | "production" = "dev"; // "production"

const loggingOverride: Record<Files, boolean> = {
    ...(Object.fromEntries(
        Object.entries(LoggingMap).map(([file]) => [file, false]),
    ) as Record<Files, boolean>),
    ...{
        useJoinRoom: true,
        useRoomChannel: true,
    },
};

export function isLoggingEnabled(filename: Files): boolean {
    console.log(`checking logging for ${filename}`);
    if (loggingOverride) {
        console.log(
            `checking logging for [override]: ${loggingOverride[filename]}`,
        );
        return loggingOverride[filename];
    }
    if (LoggingEnv == "production" || LoggingMap[filename] == false) {
        console.log(
            `checking logging for [normal]: ${loggingOverride[filename]}`,
        );
        return false;
    } else return true;
}
