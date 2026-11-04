"use client";

import { resetInput } from "@/app/components/game/InputBox";
import { joinRoomApi, startRoomApi } from "@/lib/client/api/room";
import { Files, isLoggingEnabled } from "@/lib/client/logging-manager";
import { buildLoginUrl } from "@/lib/client/ui/return-to";
import type { GameLanguage, GameState, Player } from "@/shared/types";
import { getUser } from "@/shared/utils";
import { ConsoleTransport, LogLayer } from "loglayer";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

const L: Files = "useJoinRoom";
const logger = new LogLayer({
    transport: new ConsoleTransport({
        logger: console,
        enabled: isLoggingEnabled(L),
        appendObjectData: true,
    }),
}).withPrefix(L);

const CONNECTED = 0;
const CONNECTING = 1;
const FAILED = 2;

type ConnectionState = typeof CONNECTED | typeof CONNECTING | typeof FAILED;

const CONN_LABEL: Record<ConnectionState, string> = {
    [CONNECTED]: "CONNECTED",
    [CONNECTING]: "CONNECTING",
    [FAILED]: "FAILED",
};

export interface JoinRoomResult {
    connection: ConnectionState;
    gameState: GameState | null;
    currentPlayer: Player | null;
    isHost: boolean;
    userId: string | null;
    language: GameLanguage;
    roomName: string | null;
    isStartingGame: boolean;
    handleStateChange: (next: GameState) => void;
    handleStartGame: () => Promise<void>;
}

export function useJoinRoom(
    roomId: string,
    playerName: string,
): JoinRoomResult {
    logger.withMetadata({ roomId, playerName }).debug("mount");

    const router = useRouter();
    const [connection, setConnection] = useState<ConnectionState>(CONNECTING);
    const [isHost, setIsHost] = useState(false);
    const [userId, setUserId] = useState<string | null>(null);
    const [language, setLanguage] = useState<GameLanguage>("ko");
    const [roomName, setRoomName] = useState<string | null>(null);
    const [gameState, setGameState] = useState<GameState | null>(null);
    const [currentPlayer, setCurrentPlayer] = useState<Player | null>(null);
    const [isStartingGame, setIsStartingGame] = useState(false);
    const isStartingGameRef = useRef(isStartingGame);

    const handleStateChange = useCallback((next: GameState) => {
        logger
            .withMetadata({ status: next.status, turn: next.turn })
            .debug("handleStateChange");
        setGameState(next);
    }, []);
    const handleStartGame = useCallback(async () => {
        if (isStartingGameRef.current) {
            logger.warn("handleStartGame already starting, skipping");
            return;
        }
        logger.info("handleStartGame");
        setIsStartingGame(true);
        try {
            const result = await startRoomApi(roomId);
            logger
                .withMetadata({
                    success: result.success,
                    hasGameState: !!result.gameState,
                })
                .info("handleStartGame result");
            if (result.success && result.gameState) {
                setGameState((prev) => {
                    if (!prev) return prev;
                    return {
                        ...prev,
                        ...result.gameState,
                    };
                });
            }
        } finally {
            setIsStartingGame(false);
        }
    }, [roomId]);

    useEffect(() => {
        resetInput();

        if (!playerName) {
            logger.warn("no playerName, redirecting to login");
            router.push(buildLoginUrl(`/room/${roomId}`));
            return;
        }

        const controller = new AbortController();

        void connect(
            setIsHost,
            setUserId,
            setLanguage,
            setRoomName,
            setGameState,
            setCurrentPlayer,
            setConnection,
            roomId,
            playerName,
            controller,
        );

        return () => {
            // cancelled = true;
            controller.abort();
            resetInput();
            logger.debug("cleanup (cancelled)");
        };
    }, [roomId, playerName, router]);

    logger
        .withMetadata({
            connection: CONN_LABEL[connection],
            hasGameState: !!gameState,
            isHost,
        })
        .debug("render");

    return {
        isHost,
        userId,
        language,
        roomName,
        gameState,
        currentPlayer,
        connection,
        isStartingGame,
        handleStartGame,
        handleStateChange,
    };
}

async function connect(
    setIsHost: (s: boolean) => void,
    setUserId: (s: string | null) => void,
    setLanguage: (s: GameLanguage) => void,
    setRoomName: (s: string | null) => void,
    setGameState: (s: GameState) => void,
    setCurrentPlayer: (s: Player) => void,
    setConnection: (s: ConnectionState) => void,
    roomId: string,
    playerName: string,
    controller: AbortController,
) {
    logger.withMetadata({ roomId }).info("fetching room meta");
    const metaRes = await fetch(`/api/rooms/${roomId}`);
    if (metaRes.ok) {
        const meta = await metaRes.json();
        logger
            .withMetadata({
                language: meta.room.language,
                roomName: meta.room.roomname,
                hostUserId: meta.room.host_user_id,
            })
            .info("room meta received");
        // if (!cancelled) {
        if (!controller.signal.aborted) {
            setLanguage(meta.room.language ?? "ko");
            setRoomName(meta.room.roomname ?? null);
        }
        const user = (await getUser()).data.user;
        // if (!cancelled && user) {
        if (!controller.signal.aborted && user) {
            setUserId(user.id);
            const isHostUser = meta.room.host_user_id === user.id;
            logger
                .withMetadata({ userId: user.id, isHost: isHostUser })
                .info("user identified");
            setIsHost(isHostUser);
        }
    } else {
        logger
            .withMetadata({ status: metaRes.status })
            .warn("room meta fetch failed");
    }

    // if (cancelled) return true;
    if (controller.signal.aborted) return true;

    logger.withMetadata({ roomId, playerName }).info("joining room");
    const response = await joinRoomApi({
        roomId,
        displayName: playerName,
    });

    // if (!cancelled && response.success && response.player) {
    if (!controller.signal.aborted && response.success && response.player) {
        logger
            .withMetadata({
                playerSeat: response.player.seat,
                playerName: response.player.name,
            })
            .info("join success");
        setGameState(response.gameState);
        setCurrentPlayer(response.player);
        setConnection(CONNECTED);
    } else if (!controller.signal.aborted) {
        logger
            .withMetadata({
                reason: !response.success ? response.reason : undefined,
            })
            .error("join failed");
        setConnection(FAILED);
    }

    return false;
}
