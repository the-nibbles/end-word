import { useSupabase } from "@/app/components/SupabaseProvider";
import { PlayersArray, Player } from "@/shared/types";
import { useState, useEffect } from "react";
import { ConsoleTransport, LogLayer } from "loglayer";
import { Files, isLoggingEnabled } from "@/lib/client/logging-manager";

const L: Files = "useCurrentPlayer";
const logger = new LogLayer({
    transport: new ConsoleTransport({
        logger: console,
        enabled: isLoggingEnabled(L),
        appendObjectData: true,
    }),
}).withPrefix(L);

export function useCurrentPlayer(players: PlayersArray): [Player | null, (p: Player) => void] {
    const client = useSupabase();
    const [player, setPlayer] = useState<Player | null>(null);

    useEffect(() => {
        logger.debug("effect start");
        let cancelled = false;
        client.auth
            .getUser()
            .then(({ data, error }) => {
                if (cancelled) return;
                if (error) {
                    logger
                        .withMetadata({ error: String(error) })
                        .error("getUser failed");
                    return;
                }

                const id = data.user?.id;
                if (!id) {
                    logger.warn("no ID for current user found");
                    return;
                }

                const currentPlayer =
                    players.find((p) => p?.uid === id) ?? null;
                if (!currentPlayer) {
                    logger
                        .withMetadata({ userId: id })
                        .warn("no player found for id");
                    return;
                }

                logger.debug(
                    `setting player to: ${JSON.stringify(currentPlayer)}`,
                );
                setPlayer(currentPlayer);
            })
            .catch((err) => {
                if (!cancelled) {
                    logger
                        .withMetadata({ error: String(err) })
                        .error("getUser threw");
                }
            });
        return () => {
            cancelled = true;
        };
    }, [client, players]);

    return [player, setPlayer];
}

export function useTrackCurrentPlayer(
    setPlayer: (s: Player) => void,
    players: PlayersArray,
) {
    const client = useSupabase();
    useEffect(() => {
        logger.debug("effect start");
        let cancelled = false;
        client.auth
            .getUser()
            .then(({ data, error }) => {
                if (cancelled) return;
                if (error) {
                    logger
                        .withMetadata({ error: String(error) })
                        .error("getUser failed");
                    return;
                }

                const id = data.user?.id;
                if (!id) {
                    logger.warn("no ID for current user found");
                    return;
                }

                const currentPlayer =
                    players.find((p) => p?.uid === id) ?? null;
                if (!currentPlayer) {
                    logger
                        .withMetadata({ userId: id })
                        .warn("no player found for id");
                    return;
                }

                logger.debug(
                    `setting player to: ${JSON.stringify(currentPlayer)}`,
                );
                setPlayer(currentPlayer);
            })
            .catch((err) => {
                if (!cancelled) {
                    logger
                        .withMetadata({ error: String(err) })
                        .error("getUser threw");
                }
            });
        return () => {
            cancelled = true;
        };
    }, [client, players]);
}
