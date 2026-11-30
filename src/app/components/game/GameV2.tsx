"use client";

import BusyOverlay from "@/app/components/game/BusyOverlay";
import DefinitionsPanel from "@/app/components/game/DefinitionsPanel";
import GameBoardLayout from "@/app/components/game/GameBoardLayout";
import GameOverlay from "@/app/components/game/GameOverlay";
import GameTopBar from "@/app/components/game/GameTopBar";
import {
    focusInputBox,
    getInputValue,
    resetInput,
    setInputError,
} from "@/app/components/game/InputBox";
import InputSection from "@/app/components/game/InputSection";
import PlayersRoster, {
    shouldShowPlayersBar,
} from "@/app/components/game/PlayersRoster";
import PlayFocusPanel from "@/app/components/game/PlayFocusPanel";
import PlayStatusGrid from "@/app/components/game/PlayStatusGrid";
import { useGameState } from "@/app/hooks/useGameState";
import { usePlayerExit } from "@/app/hooks/usePlayerExit";
import { useRoomChannel } from "@/app/hooks/useRoomChannel";
import { useTypingDraft } from "@/app/hooks/useTypingDraft";
import { playerExitApi, submitWordApi } from "@/lib/client/api/room";
import { submitWordCallback } from "@/lib/client/game/word-submit";
import { gameStrings } from "@/lib/client/ui/game-strings";
import { CustomDispatch, gameStateReducer } from "@/shared/GameState";

import { DictionaryEntry, GameState, Player, Spectator } from "@/shared/types";
import type { TypingDraftPayload } from "@/shared/typingDraft";
import { isWordAlreadyUsed } from "@/shared/usedWords";
import { randomUUID, turnToPlayerIndex } from "@/shared/utils";
import { appendDefinitionToHistory } from "@/shared/wordDefinition";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import TimerBar from "./TimerBar";
// import { useTimer } from "@/app/hooks/useTimer";
import EmoteBanner from "@/app/components/game/EmoteBanner";
import EmoteButton from "@/app/components/game/EmoteButton";
import EmotePicker from "@/app/components/game/EmotePicker";
import { useCountdown } from "@/app/hooks/useCountdown";
import { useTrackCurrentPlayer } from "@/app/hooks/useCurrentPlayer";
import { ActiveEmote, EMOTE_THROTTLE_MS, EmotePayload } from "@/shared/emote";
import { ConsoleTransport, LogLayer } from "loglayer";
import { Files, isLoggingEnabled } from "@/lib/client/logging-manager";

const L: Files = "GameV2";
const logger = new LogLayer({
    transport: new ConsoleTransport({
        logger: console,
        enabled: isLoggingEnabled(L),
        appendObjectData: true,
    }),
}).withPrefix(L);

export interface GameV2Props {
    roomId: string;
    roomName?: string | null;
    userId: string;
    gameState: GameState;
    currentPlayer: Player;
    language?: "en" | "ko";
    isHost?: boolean;
    isStartingGame?: boolean;
    onStateChange: (state: GameState) => void;
    onRoomClosed?: () => void;
    onStartGame?: () => void;
}

export default function GameV2({
    roomId,
    roomName = null,
    userId,
    gameState: initialState,
    currentPlayer: initialPlayer,
    language = "ko",
    isHost = false,
    isStartingGame = false,
    onStartGame,
    onStateChange,
    onRoomClosed: onRoomClosedProp,
}: GameV2Props) {
    // =========================================================================
    // # state / reducer / ref hooks + varibles
    // =========================================================================
    // ## hooks
    // =========================================================================
    const [gameState, gameStateDispatch] = useReducer(
        gameStateReducer,
        initialState,
    );

    const [currentPlayer, setCurrentPlayer] = useState(initialPlayer);

    const [definitionHistory, setDefinitionHistory] = useState<
        DictionaryEntry[]
    >([]);

    const { exitGame, isExiting, onRoomClosed } = usePlayerExit({
        roomId,
        isHost,
    });

    const [activeEmotes, setActiveEmotes] = useState<ActiveEmote[]>([]);
    const [emotePickerOpen, setEmotePickerOpen] = useState(false);
    const [emoteThrottled, setEmoteThrottled] = useState(false);
    const emoteBtnRef = useRef<HTMLButtonElement>(null);
    const emoteThrottleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const sendEmoteRef = useRef<(payload: EmotePayload) => void>(() => {});

    const parentStateRef = useRef(gameState);
    const onTypingDraftRef = useRef<(payload: TypingDraftPayload) => void>(
        () => {},
    );
    const timerExpiredRef = useRef(false);
    const timerExpiredTurnRef = useRef(gameState.turn);
    const timerSyncTurnRef = useRef(-1);
    const spectatorCountRef = useRef(0);
    if (!currentPlayer) {
        logger.debug("currentPlayer == null; terminating");
    }

    // =========================================================================
    // ## variables
    // =========================================================================
    const interactionLocked = isExiting || isStartingGame;
    const multiplayer = shouldShowPlayersBar(gameState);

    const turnSeat = turnToPlayerIndex(
        gameState.turn,
        gameState.connectedPlayers,
    );

    const {
        isSubmitting,
        isGamePlaying,
        isMyTurn,
        isPlayerDead,
        isInputDisabled,
        isTimerPaused,
        isSoloGame,
        playerCount,
        forceInputDisabled,
        setForceInputDisabled,
    } = useGameState(gameState, currentPlayer);

    // =========================================================================
    // ## callback hooks
    // =========================================================================
    const handleExit = useCallback(() => {
        if (interactionLocked) {
            logger.debug("handleExit blocked (interactionLocked)");
            return;
        }
        logger.info("handleExit");
        exitGame();
    }, [interactionLocked, exitGame]);

    const handleEmoteReceive = useCallback(
        (payload: EmotePayload) => {
            logger
                .withMetadata({ seat: payload.seat, value: payload.value })
                .debug("handleEmoteReceive");
            if (payload.userId === userId) return;
            setActiveEmotes((prev) => [
                ...prev,
                { ...payload, id: randomUUID() },
            ]);
        },
        [userId],
    );

    const handleEmoteComplete = useCallback((id: string) => {
        setActiveEmotes((prev) => prev.filter((e) => e.id !== id));
    }, []);

    const handleEmoteSelect = useCallback(
        (value: string) => {
            setEmotePickerOpen(false);
            const seat = currentPlayer.seat;
            if (seat === undefined) return;

            const payload: EmotePayload = {
                userId,
                seat,
                kind: "image",
                value,
            };
            const activeEmote: ActiveEmote = { ...payload, id: randomUUID() };
            setActiveEmotes((prev) => [...prev, activeEmote]);
            sendEmoteRef.current(payload);

            setEmoteThrottled(true);
            if (emoteThrottleRef.current)
                clearTimeout(emoteThrottleRef.current);
            emoteThrottleRef.current = setTimeout(
                () => setEmoteThrottled(false),
                EMOTE_THROTTLE_MS,
            );
        },
        [userId, currentPlayer.seat],
    );

    const handleEmoteToggle = useCallback(() => {
        if (emoteThrottled) return;
        setEmotePickerOpen((prev) => !prev);
    }, [emoteThrottled]);

    /**
     * Synchronizes the local game state with the parent component.
     *
     * This function ensures any changes to the local game state are communicated back
     * to the parent component via the `onStateChange` callback. It's wrapped in a
     * useCallback to prevent unnecessary re-creations and to optimize performance.
     *
     * @param next - The updated GameState to propagate to the parent.
     */
    const syncParent = useCallback(
        (next: GameState) => {
            onStateChange(next);
        },
        [onStateChange],
    );

    /**
     * Updates the local game state in response to a remote game state emission.
     *
     * `applyRemote` applies an incoming GameState update from the server (or another player)
     * by dispatching a `gameStateUpdateClient` action to the reducer. This action merges the
     * incoming update into the current local state, ensuring the UI stays in sync with
     * the latest authoritative game state.
     *
     * @param emit - The new state emitted from the server (GameState).
     */
    const applyRemote = useCallback(
        (emit: GameState) => {
            logger
                .withMetadata({
                    turn: emit.turn,
                    status: emit.status,
                    connectedPlayers: emit.connectedPlayers,
                })
                .info("applyRemote");
            gameStateDispatch({
                type: "gameStateUpdateClient",
                payload: [emit, currentPlayer],
            });
        },
        [currentPlayer],
    );

    const appendDefinition = useCallback((definition: DictionaryEntry) => {
        logger.withMetadata({ key: definition.key }).info("appendDefinition");
        setDefinitionHistory((current) =>
            appendDefinitionToHistory(current, definition),
        );
    }, []);

    const handleTimerExpire = useCallback(() => {
        logger
            .withMetadata({ playerCount, seat: currentPlayer.seat })
            .warn("handleTimerExpire");
        setForceInputDisabled(true);
        if (currentPlayer) {
            const seat = currentPlayer.seat;
            if (seat === undefined) {
                logger.error("handleTimerExpire seat is undefined");
                return;
            }
            logger.info("handleTimerExpire killing player and advancing turn");
            gameStateDispatch({
                type: "killPlayerAndNextTurn",
                payload: [gameState, seat],
            });
        }
        void playerExitApi(roomId, "TIMEOUT").then((result) => {
            if (!result.gameState) {
                logger
                    .withMetadata({ result })
                    .warn("handleTimerExpire server timer expiry failed");
            }
        });
    }, [
        currentPlayer,
        gameState,
        gameStateDispatch,
        playerCount,
        roomId,
        setForceInputDisabled,
    ]);

    const setIsSubmitting = useCallback(
        (isSubmiting: boolean) => {
            logger
                .withMetadata({
                    submitting: isSubmiting,
                    status: gameState.status,
                })
                .info("setIsSubmitting");
            gameStateDispatch({
                type: "clientSetIsSubmitting",
                payload: [gameState, isSubmiting],
            });
        },
        [gameState, gameStateDispatch],
    );

    // =========================================================================
    // ## custom hooks
    // =========================================================================

    /**
     * Ref bridge so `useRoomChannel` (called first) can forward incoming typing-draft
     * broadcasts to the `onTypingDraft` callback created by `useTypingDraft` (called second).
     */
    const { sendTypingDraft, sendTimerSync, sendTimerSyncRequest, sendEmote } =
        useRoomChannel(roomId, {
            userId,
            isHost,
            onUpdate: applyRemote,
            onRoomClosed: onRoomClosedProp,
            onTimerSyncRequest: () => {
                if (isMyTurn && gameState.status === "playing") {
                    logger
                        .withMetadata({
                            remaining: countdown.remainingSeconds,
                            paused: countdown.isPaused,
                        })
                        .info("timerSync requested, sending");
                    sendTimerSync({
                        remaining: countdown.remainingSeconds,
                        paused: countdown.isPaused,
                    });
                }
            },
            onSpectatorsUpdate: (spectators: Spectator[]) => {
                const prev = spectatorCountRef.current;
                spectatorCountRef.current = spectators.length;
                if (
                    spectators.length > prev &&
                    isMyTurn &&
                    gameState.status === "playing"
                ) {
                    logger
                        .withMetadata({
                            remaining: countdown.remainingSeconds,
                            paused: countdown.isPaused,
                        })
                        .info("spectator joined, broadcasting timer sync");
                    sendTimerSync({
                        remaining: countdown.remainingSeconds,
                        paused: countdown.isPaused,
                    });
                    setTimeout(() => {
                        sendTimerSync({
                            remaining: countdown.remainingSeconds,
                            paused: countdown.isPaused,
                        });
                    }, 400);
                }
            },
            onTypingDraft: (payload) => {
                onTypingDraftRef.current(payload);
            },
            onEmote: handleEmoteReceive,
            onWordDefinition: appendDefinition,
            presenceSeat: currentPlayer.seat,
        });

    const { remoteDraft, clearRemoteDraft, onTypingDraft } = useTypingDraft(
        roomId,
        {
            userId,
            broadcastEnabled: isMyTurn,
            turnSeat: currentPlayer.seat,
            receiveEnabled: multiplayer && gameState.status === "playing",
            sendTypingDraft,
        },
    );

    const turnTypingText =
        multiplayer &&
        !isMyTurn &&
        remoteDraft?.text &&
        remoteDraft.seat === turnSeat
            ? remoteDraft.text
            : undefined;

    const countdown = useCountdown(
        gameState.timerDuration,
        gameState.status,
        isTimerPaused || isSubmitting,
    );

    void useTrackCurrentPlayer(setCurrentPlayer, gameState.players);

    const submitButton = useCallback(async () => {
        if (gameState.status === "finished") {
            logger.debug("submitButton: game finished, skipping");
            return;
        }
        const word = getInputValue();
        const emptyInput = !word || word.length === 0;

        if (emptyInput) {
            logger.debug("submitButton: empty input");
            setInputError(true);
            setIsSubmitting(false);
        } else if (isWordAlreadyUsed(gameState, word)) {
            logger
                .withMetadata({ word })
                .debug("submitButton: word already used");
            setInputError(true, gameStrings.wordAlreadyUsed);
            focusInputBox();
            setIsSubmitting(false);
        } else {
            logger
                .withMetadata({
                    word,
                    isMyTurn,
                    remaining: countdown.remainingSeconds,
                    turn: gameState.turn,
                })
                .info("submitButton submitting");
            sendTimerSync({
                remaining: countdown.remainingSeconds,
                paused: true,
            });
            const response = await submitWordApi(
                roomId,
                word,
                countdown.remainingSeconds,
            );
            logger
                .withMetadata({
                    success: response.success,
                    reason: (response as any).reason,
                    remaining: countdown.remainingSeconds,
                })
                .info("submitButton response");
            const customDispatch: CustomDispatch = submitWordCallback(
                gameState,
                currentPlayer,
                gameStateDispatch,
                setInputError,
                response,
                word,
            );
            if (response.success) {
                if (response.definition) {
                    appendDefinition(response.definition);
                }
                resetInput();
            } else {
                focusInputBox();
                customDispatch.payload[1].push("clientSetIsSubmitting");
                customDispatch.payload[2].push([false]);
                logger.debug("submitButton wrong word, timer stays unpaused");
            }
            gameStateDispatch(customDispatch);
        }
    }, [
        appendDefinition,
        countdown.remainingSeconds,
        currentPlayer,
        gameState,
        isMyTurn,
        isSubmitting,
        roomId,
        sendTimerSync,
        setIsSubmitting,
    ]);

    // =========================================================================
    // effects
    // =========================================================================
    useEffect(() => {
        sendEmoteRef.current = sendEmote;
        onTypingDraftRef.current = onTypingDraft;
    }, []);

    useEffect(() => {
        clearRemoteDraft();
    }, [gameState.turn, gameState.matchLetter.block, clearRemoteDraft]);

    useEffect(() => {
        if (initialState.status !== gameState.status) {
            gameStateDispatch({
                type: "replaceGameState",
                payload: [initialState],
            });
        }
    }, [initialState.status]);

    useEffect(() => {
        parentStateRef.current = initialState;
    }, [initialState]);

    useEffect(() => {
        if (gameState === parentStateRef.current) return;
        syncParent(gameState);
    }, [gameState, syncParent]);

    useEffect(() => {
        // logger.withMetadata({ status: gameState.status, isMyTurn, remaining: countdown.remainingSeconds, turn: gameState.turn, isTimerPaused, timerExpired: timerExpiredRef.current }).debug("turn/timer effect");
        if (gameState.status === "playing") {
            void (isMyTurn ? countdown.start() : countdown.pause());
            if (isMyTurn && timerSyncTurnRef.current !== gameState.turn) {
                timerSyncTurnRef.current = gameState.turn;
                sendTimerSync({
                    remaining: countdown.remainingSeconds,
                    paused: false,
                });
            }
            if (countdown.remainingSeconds === 0 && !timerExpiredRef.current) {
                timerExpiredRef.current = true;
                timerExpiredTurnRef.current = gameState.turn;
                handleTimerExpire();
            } else if (countdown.remainingSeconds > 0) {
                timerExpiredRef.current = false;
            }
        } else {
            countdown.pause();
            timerExpiredRef.current = false;
        }
    }, [countdown.remainingSeconds, gameState.status, isMyTurn]);

    useEffect(() => {
        logger
            .withMetadata({
                status: gameState.status,
                isMyTurn,
                isPaused: countdown.isPaused,
                remaining: countdown.remainingSeconds,
            })
            .debug("status effect");
        if (gameState.status === "playing" && isMyTurn) {
            countdown.start();
        } else {
            countdown.pause();
        }
    }, [gameState.status]);

    useEffect(() => {
        if (isStartingGame) {
            countdown.reset();
        }
    }, [isStartingGame]);

    useEffect(() => {
        if (gameState.submitting) {
            logger
                .withMetadata({
                    isMyTurn,
                    turn: gameState.turn,
                    seat: currentPlayer.seat,
                })
                .debug("isMyTurn effect: clearing submitting");
            gameStateDispatch({
                type: "clientSetIsSubmitting",
                payload: [gameState, false],
            });
        }
    }, [isMyTurn]);

    return (
        <>
            {/*<button className="btn btn-primary" onClick={() => { console.log('[TEST] pause clicked'); setIsSubmitting(true)}}> test pause </button>
            <button className="btn btn-secondary" onClick={() => { console.log('[TEST] resume clicked'); setIsSubmitting(false)}}> test resume </button>*/}
            {gameState.status === "playing" && isExiting && (
                <BusyOverlay message={gameStrings.leavingRoom} />
            )}
            <GameOverlay
                status={gameState.status}
                players={gameState.players}
                connectedPlayers={gameState.connectedPlayers}
                isHost={isHost}
                host={currentPlayer}
                onStartGame={onStartGame}
                onBackToLobby={handleExit}
                isStartingGame={isStartingGame}
                isLeavingLobby={isExiting}
                roomId={roomId}
                // onRoleToggle={(targetRole, player) => {
                //     if (targetRole === "player" && player) {
                //         gameStateDispatch({
                //             type: "custom",
                //             payload: [
                //                 gameState,
                //                 ["updateThisPlayer"],
                //                 [[player]],
                //             ],
                //         });
                //     }
                // }}
            />
            {/* <p> timer: {countdown.remainingSeconds}</p> */}
            <GameBoardLayout
                topBar={
                    <GameTopBar
                        turn={gameState.turn ?? 1}
                        roomName={roomName}
                        onExit={handleExit}
                        exitDisabled={interactionLocked}
                    />
                }
                playFocus={
                    <PlayFocusPanel
                        status={
                            <PlayStatusGrid
                                matchLetter={gameState.matchLetter}
                                yourHealth={currentPlayer.health}
                                yourName={currentPlayer.name}
                            />
                        }
                        input={
                            <InputSection
                                matchLetter={gameState.matchLetter}
                                disabled={isInputDisabled || forceInputDisabled}
                                onSubmit={submitButton}
                                setIsSubmitting={setIsSubmitting}
                                submitState={gameState.submitting!}
                                language={language}
                                embedded
                            />
                        }
                        disabled={isInputDisabled || forceInputDisabled}
                        timerBar={
                            <TimerBar
                                timer={countdown}
                                // isSubmitting={gameState.submitting ?? false}
                            />
                        }
                    />
                }
                wordHistory={
                    <DefinitionsPanel
                        definitions={definitionHistory}
                        language={language}
                    />
                }
                playersBar={
                    shouldShowPlayersBar(gameState) ? (
                        <PlayersRoster
                            gameState={gameState}
                            turnTypingText={turnTypingText}
                            timer={countdown}
                            activeEmotes={activeEmotes}
                            onEmoteComplete={handleEmoteComplete}
                        />
                    ) : undefined
                }
                emoteArea={
                    <div className="g2-emote-area">
                        <EmoteButton
                            onClick={handleEmoteToggle}
                            disabled={emoteThrottled}
                            buttonRef={emoteBtnRef}
                        />
                        <EmotePicker
                            open={emotePickerOpen}
                            onSelect={handleEmoteSelect}
                            onClose={() => setEmotePickerOpen(false)}
                            anchorRef={emoteBtnRef}
                        />
                        {!shouldShowPlayersBar(gameState) &&
                            activeEmotes.map((em, idx) => (
                                <div
                                    key={em.id}
                                    className="g2-emote-banner-wrapper"
                                    style={{ bottom: `${4 + idx * 36}px` }}
                                >
                                    <EmoteBanner
                                        value={em.value}
                                        onComplete={() =>
                                            handleEmoteComplete(em.id)
                                        }
                                    />
                                </div>
                            ))}
                    </div>
                }
            />
        </>
    );
}
