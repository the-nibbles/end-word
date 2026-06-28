# Bugs

| ID | Description | Severity | Status | Reported | Fixed In |
|----|-------------|----------|--------|----------|----------|
| B1 | Host presence DISCONNECT dissolves whole room | Critical | Fixed | 2026-06-27 | master |
| | Host's useRoomChannel presence handler called playerExitApi(roomId, "DISCONNECT") without specifying which player to disconnect. Server route used getSessionUser() — returning the host's ID — so handlePlayerLeave saw row.host_user_id === userId and dissolved the room. Fix: added targetUserId to PlayerExitEvent; route uses targetUserId instead of session user when the caller is the host; useRoomChannel passes p.user_id as targetUserId. | | | | |

