import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Crown,
  Download,
  FastForward,
  FlaskConical,
  LayoutGrid,
  Lock,
  Moon,
  Pencil,
  Play,
  RotateCcw,
  Eraser,
  Sun,
  Table2,
  Trash2,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  calculateRoundScore,
  canDealerBid,
  createDefaultPlayers,
  recolorPlayers,
  availableColorsFor,
  withPlayerColors,
  createEmptyRounds,
  DEFAULT_CONFIG,
  getDealerIndexForRound,
  getInProgressRoundIndex,
  getPlayerStats,
  getRoundRobinPlayers,
  getNextBidderIndex,
  getActualsHint,
  getBidHint,
  getBlockedBid,
  getActualMax,
  getRoundSummary,
  getStartingCards,
  isExactEstimateHit,
  isRoundDisabled,
  MAX_PLAYERS,
  MIN_PLAYERS,
  Player,
  RoundData,
  syncRoundsWithPlayersAndConfig,
  getMedalTier,
} from './game/bonusRules';
import { downloadResultsImage } from './game/resultsImage';
import { demoStep } from './game/demo';
import { playAlert, playChime, playSuccess, setSoundEnabled, isSoundEnabled, subscribeSound } from './game/sound';
import { pickDemoNames } from './game/demoNames';
import { ColorPicker } from './components/ColorPicker';
import { VERSION_LABEL } from './version';
import { Confetti, type ConfettiBurst } from './components/Confetti';
import { CountUp } from './components/CountUp';
import { ConfirmModal } from './components/ConfirmModal';
import { BentoDashboard } from './components/BentoDashboard';
import { PlayerNameInput } from './components/PlayerNameInput';
import { BentoStepper } from './components/BentoStepper';
import { PhoneView } from './components/PhoneView';

const STORAGE_KEY = 'bonus-card-game-v1';

type ViewMode = 'bento' | 'table';

// Narrow screens, or a touch phone held sideways (short and wide), always get
// the Phone layout. There is no manual switch: it follows the screen size live.
const PHONE_QUERY =
  '(max-width: 600px), (max-height: 500px) and (pointer: coarse)';

function usePhoneScreen(): boolean {
  const [isPhone, setIsPhone] = useState<boolean>(() => {
    try {
      return window.matchMedia(PHONE_QUERY).matches;
    } catch {
      return false;
    }
  });
  useEffect(() => {
    let mql: MediaQueryList;
    try {
      mql = window.matchMedia(PHONE_QUERY);
    } catch {
      return;
    }
    const onChange = () => setIsPhone(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);
  return isPhone;
}

interface SavedState {
  players: Player[];
  rounds: RoundData[];
  /** True when the current game was played with the Demo button. */
  demoGame?: boolean;
  /** Sound effects on/off (off by default). */
  sound?: boolean;
  darkMode: boolean;
  viewMode: ViewMode;
  /** The Start Game button was pressed: names and colors are locked. */
  started?: boolean;
}

function loadSavedState(): SavedState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedState>;
    if (
      !Array.isArray(parsed.players) ||
      parsed.players.length < MIN_PLAYERS ||
      parsed.players.length > MAX_PLAYERS ||
      !Array.isArray(parsed.rounds)
    ) {
      return null;
    }
    const rounds = syncRoundsWithPlayersAndConfig(
      parsed.rounds,
      parsed.players,
      DEFAULT_CONFIG,
    );
    return {
      players: withPlayerColors(parsed.players),
      rounds,
      darkMode: Boolean(parsed.darkMode),
      demoGame: Boolean(parsed.demoGame),
      sound: Boolean(parsed.sound),
      viewMode: parsed.viewMode === 'table' ? 'table' : 'bento',
      started: Boolean(parsed.started),
    };
  } catch {
    return null;
  }
}

/** `onExit` leaves the scoreboard for the start page (the page with the three choices). */
export default function App({ onExit, active = true }: { onExit?: () => void; /** False while another screen is shown on top of the (still mounted) scoreboard. */ active?: boolean } = {}) {
  const initial = useMemo(() => loadSavedState(), []);

  const [players, setPlayers] = useState<Player[]>(
    () => initial?.players ?? createDefaultPlayers(4),
  );
  const [rounds, setRounds] = useState<RoundData[]>(
    () => initial?.rounds ?? createEmptyRounds(createDefaultPlayers(4), DEFAULT_CONFIG),
  );
  const [darkMode, setDarkMode] = useState<boolean>(
    () => initial?.darkMode ?? false,
  );
  // Always open in the Classic view; the saved choice is ignored. The toggle still works
  // during a session.
  const [viewMode, setViewMode] = useState<ViewMode>('table');
  const [gameStarted, setGameStarted] = useState<boolean>(
    () => initial?.started ?? false,
  );
  const isPhone = usePhoneScreen();
  const [isDemoGame, setIsDemoGame] = useState<boolean>(
    () => initial?.demoGame ?? false,
  );
  const [soundOn, setSoundOn] = useState<boolean>(
    () => initial?.sound ?? false,
  );
  // true right after clicking the sound button, until the mouse leaves it
  const [soundJustToggled, setSoundJustToggled] = useState(false);
  const roundsRef = useRef<RoundData[]>(rounds);
  roundsRef.current = rounds;

  const [pendingPlayerCount, setPendingPlayerCount] = useState<number | null>(
    null,
  );
  const [confirmNewGameOpen, setConfirmNewGameOpen] = useState(false);
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  const classicControlsRef = useRef<Record<string, HTMLButtonElement | null>>(
    {},
  );

  useEffect(() => {
    document.documentElement.setAttribute(
      'data-theme',
      darkMode ? 'dark' : 'light',
    );
  }, [darkMode]);

  useEffect(() => {
    const payload: SavedState = {
      players,
      rounds,
      demoGame: isDemoGame,
      sound: soundOn,
      darkMode,
      viewMode,
      started: gameStarted,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [players, rounds, darkMode, viewMode, isDemoGame, soundOn, gameStarted]);

  useEffect(() => {
    setSoundEnabled(soundOn);
  }, [soundOn]);

  // the card game has its own sound button: follow it
  useEffect(() => subscribeSound(() => setSoundOn(isSoundEnabled())), []);


  const startingCards = getStartingCards(players.length);

  const roundSummaries = useMemo(
    () => rounds.map((round) => getRoundSummary(round, players)),
    [rounds, players],
  );

  // Alert sound when a round's estimates add up to the forbidden total.
  const forbiddenSeen = useRef<Set<number>>(new Set());
  useEffect(() => {
    const now = new Set<number>();
    roundSummaries.forEach((s, idx) => {
      if (s.hasForbiddenEstimateTotal) {
        now.add(idx);
        if (!forbiddenSeen.current.has(idx)) playAlert();
      }
    });
    forbiddenSeen.current = now;
  }, [roundSummaries]);

  const playerStats = useMemo(
    () => getPlayerStats(rounds, players, true),
    [rounds, players],
  );

  const committedStats = useMemo(
    () => getPlayerStats(rounds, players, true),
    [rounds, players],
  );

  const leaderboard = useMemo(() => {
    // Seating order (fixed) — used for display so names never reshuffle.
    const seated = players.map((p, index) => ({
      player: p,
      index,
      ...playerStats[p.id],
    }));
    const ranked = [...seated].sort(
      (a, b) => b.total - a.total || b.hits - a.hits,
    );

    const topScore = ranked[0]?.total ?? 0;

    // Committed top score — only from completed rounds
    const committedTop = Math.max(
      0,
      ...players.map((p) => committedStats[p.id]?.total ?? 0),
    );

    return { seated, ranked, topScore, committedTopScore: committedTop };
  }, [players, playerStats, committedStats]);

  const activeRoundIndex = useMemo(() => {
    const idx = roundSummaries.findIndex((s) => !s.isRoundComplete);
    return idx === -1 ? rounds.length - 1 : idx;
  }, [roundSummaries, rounds.length]);

  const inProgressRoundIndex = useMemo(
    () => getInProgressRoundIndex(rounds, roundSummaries),
    [rounds, roundSummaries],
  );

  const completedRoundsCount = useMemo(
    () => roundSummaries.filter((s) => s.isRoundComplete).length,
    [roundSummaries],
  );

  const isGameFinished =
    rounds.length > 0 && completedRoundsCount === rounds.length;

  // Chime once at the moment the game finishes.
  const wasFinished = useRef(isGameFinished);
  // A short, gentle celebration (count-up, shimmer, a little confetti) timed with that chime.
  const [celebrating, setCelebrating] = useState(false);
  const [bursts, setBursts] = useState<ConfettiBurst[]>([]);
  useEffect(() => {
    if (isGameFinished && !wasFinished.current) {
      playSuccess();
      setCelebrating(true);
    }
    if (!isGameFinished) setCelebrating(false);
    wasFinished.current = isGameFinished;
  }, [isGameFinished]);
  useEffect(() => {
    if (!celebrating) {
      setBursts([]);
      return;
    }
    // little confetti bursts pop out of the winner's card(s), wherever they are on screen
    const raf = window.requestAnimationFrame(() => {
      const winners = Array.from(
        document.querySelectorAll<HTMLElement>(
          '.standing-card.is-leader, .bento-leader-row.is-leader, .ph-leader-row.is-leader',
        ),
      );
      setBursts(
        winners.map((el) => {
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }),
      );
    });
    const t = window.setTimeout(() => setCelebrating(false), 6200);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t);
    };
  }, [celebrating]);

  // Whose turn it is in the active round (dealer + next player to bid).
  const activeRoundData = rounds[activeRoundIndex];
  const activeDealerIdx = getDealerIndexForRound(
    activeRoundIndex,
    0,
    players.length,
  );
  const activeNextIdx =
    activeRoundData && !isGameFinished
      ? getNextBidderIndex(activeRoundData, players, activeDealerIdx)
      : null;

  const hasAnyRoundData = useMemo(
    () =>
      rounds.some((r) =>
        players.some(
          (p) =>
            r.entries[p.id]?.estimate !== null ||
            r.entries[p.id]?.actual !== null,
        ),
      ),
    [rounds, players],
  );

  const [demoRunning, setDemoRunning] = useState(false);

  // Hidden admin mode: typing "adminmode" while the scoreboard is on screen reveals the Demo/Finish buttons.
  // It only exists when the site is opened on this computer (localhost): on the live site typing it does nothing.
  // It listens only on the scoreboard (not on the home page, play modes or Group Play), and it switches off again when you leave it.
  // Intentionally not persisted, so it resets on every refresh / new open.
  const [adminMode, setAdminMode] = useState(false);
  useEffect(() => {
    if (!active || !['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)) {
      setAdminMode(false);
      return;
    }
    const secret = 'adminmode';
    let typed = '';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
      typed = (typed + e.key.toLowerCase()).slice(-secret.length);
      if (typed === secret) setAdminMode(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active]);

  // Names and colors are frozen once Start Game is pressed, or any estimate/actual
  // has been entered, or a round started.
  const namesLocked =
    gameStarted || demoRunning || hasAnyRoundData || rounds.some((r) => r.started);

  const hasCustomPlayerNames = useMemo(
    () =>
      players.some(
        (p, idx) =>
          p.name.trim() !== '' && p.name.trim() !== `Player ${idx + 1}`,
      ),
    [players],
  );

  const applyPlayerCountChange = (nextCount: number) => {
    if (nextCount === players.length) return;
    if (nextCount < MIN_PLAYERS || nextCount > MAX_PLAYERS) return;

    const nextPlayers = createDefaultPlayers(nextCount);
    setPlayers(nextPlayers);
    setRounds(createEmptyRounds(nextPlayers, DEFAULT_CONFIG));
    setIsDemoGame(false);
    setGameStarted(false);
  };

  const handlePlayerCountChange = (nextCount: number) => {
    if (nextCount === players.length) return;
    if (nextCount < MIN_PLAYERS || nextCount > MAX_PLAYERS) return;

    if (hasAnyRoundData || hasCustomPlayerNames) {
      setPendingPlayerCount(nextCount);
      return;
    }

    applyPlayerCountChange(nextCount);
  };

  const handlePlayerColorChange = (playerId: string, color: string) => {
    setPlayers((prev) =>
      prev.map((p) => (p.id === playerId ? { ...p, color } : p)),
    );
  };

  const handlePlayerNameChange = (playerId: string, name: string) => {
    setPlayers((prev) =>
      prev.map((p) => (p.id === playerId ? { ...p, name } : p)),
    );
  };

  const handlePlayerNameBlur = (playerId: string, fallbackIndex: number) => {
    setPlayers((prev) =>
      prev.map((p) => {
        if (p.id !== playerId) return p;
        const trimmed = p.name.trim();
        return {
          ...p,
          name: trimmed || `Player ${fallbackIndex + 1}`,
        };
      }),
    );
  };

  const handleCellValueChange = (
    roundIndex: number,
    playerId: string,
    field: 'estimate' | 'actual',
    nextValue: number | null,
  ) => {
    setRounds((prev) =>
      prev.map((round, idx) => {
        if (idx !== roundIndex) return round;
        const dealerIdx = getDealerIndexForRound(idx, 0, players.length);
        const dealerId = players[dealerIdx]?.id;
        const currentEntry = round.entries[playerId] ?? {
          estimate: null,
          actual: null,
        };
        const updatedEntries: RoundData['entries'] = {
          ...round.entries,
          [playerId]: {
            ...currentEntry,
            [field]: nextValue,
          },
        };
        // If a non-dealer clears their estimate before Play, clear dealer's estimate so dealer still bids last.
        if (
          field === 'estimate' &&
          nextValue === null &&
          !round.started &&
          dealerId &&
          playerId !== dealerId &&
          updatedEntries[dealerId]
        ) {
          updatedEntries[dealerId] = {
            ...updatedEntries[dealerId],
            estimate: null,
          };
        }
        return {
          ...round,
          entries: updatedEntries,
        };
      }),
    );
  };

  const handleClearRound = (roundIndex: number) => {
    setRounds((prev) =>
      prev.map((round, idx) => {
        if (idx !== roundIndex || round.completed) return round;
        const cleared: RoundData['entries'] = {};
        for (const p of players) {
          cleared[p.id] = { estimate: null, actual: null };
        }
        return { ...round, started: false, completed: false, entries: cleared };
      }),
    );
  };

  // After Play, put the keyboard focus on the left-most Actual box of that
  // round (first column in the classic table, top row in Bento).
  const focusFirstActual = (roundIndex: number) => {
    const round = rounds[roundIndex];
    if (!round) return;
    const suffix = ` Game of ${round.cards} Actual Wins`;
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      const box = Array.from(
        document.querySelectorAll<HTMLButtonElement>('[role="combobox"]'),
      ).find((el) => (el.getAttribute('aria-label') ?? '').endsWith(suffix));
      if (box && !box.disabled) {
        box.focus();
        window.clearInterval(timer);
      } else if (tries >= 25) {
        window.clearInterval(timer); // give up quietly after ~1.2 s
      }
    }, 50);
  };

  const handleStartRound = (roundIndex: number) => {
    const summary = roundSummaries[roundIndex];
    if (!summary?.canStartPlay) return;
    setRounds((prev) =>
      prev.map((round, idx) =>
        idx === roundIndex ? { ...round, started: true } : round,
      ),
    );
    focusFirstActual(roundIndex);
  };

  // After a round is finished, put the keyboard focus straight on the first
  // bidder's Estimate box of the next round (works in both layouts).
  const focusFirstBidder = (nextRoundIndex: number) => {
    const nextRound = rounds[nextRoundIndex];
    if (!nextRound) return;
    const dealerIdx = getDealerIndexForRound(nextRoundIndex, 0, players.length);
    const first = getRoundRobinPlayers(players, dealerIdx)[0];
    if (!first) return;
    const base = first.player.name || `Player ${first.playerIndex + 1}`;
    const wanted = new Set([
      `${base} Game of ${nextRound.cards} Estimate`,
      `${first.player.name.trim() || `Player ${first.playerIndex + 1}`} Game of ${
        nextRound.cards
      } Estimate`,
    ]);
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      const box = Array.from(
        document.querySelectorAll<HTMLButtonElement>('[role="combobox"]'),
      ).find((el) => wanted.has(el.getAttribute('aria-label') ?? ''));
      if (box && !box.disabled) {
        box.focus();
        window.clearInterval(timer);
      } else if (tries >= 25) {
        window.clearInterval(timer); // give up quietly after ~1.2 s
      }
    }, 50);
  };

  const handleCompleteRound = (roundIndex: number) => {
    const summary = roundSummaries[roundIndex];
    if (!summary?.canFinishRound) return;
    setRounds((prev) =>
      prev.map((round, idx) =>
        idx === roundIndex ? { ...round, completed: true } : round,
      ),
    );
    if (roundIndex + 1 < rounds.length) focusFirstBidder(roundIndex + 1);
  };

  const handleClassicTab = (
    roundIndex: number,
    pIdx: number,
    field: 'estimate' | 'actual',
    shiftKey: boolean,
    dealerIdx: number,
  ): boolean => {
    if (field === 'estimate') {
      const rr = getRoundRobinPlayers(players, dealerIdx);
      const pos = rr.findIndex((item) => item.playerIndex === pIdx);
      if (pos === -1) return false;

      if (!shiftKey) {
        for (let i = pos + 1; i < rr.length; i++) {
          const nextEl =
            classicControlsRef.current[
              `${roundIndex}-est-${rr[i].playerIndex}`
            ];
          if (nextEl && !nextEl.disabled) {
            nextEl.focus();
            return true;
          }
        }
        const actionEl = classicControlsRef.current[`${roundIndex}-action`];
        if (actionEl && !actionEl.disabled) {
          actionEl.focus();
          return true;
        }
        return false;
      }

      for (let i = pos - 1; i >= 0; i--) {
        const prevEl =
          classicControlsRef.current[`${roundIndex}-est-${rr[i].playerIndex}`];
        if (prevEl && !prevEl.disabled) {
          prevEl.focus();
          return true;
        }
      }
      return false;
    }

    if (!shiftKey) {
      for (let i = pIdx + 1; i < players.length; i++) {
        const nextEl = classicControlsRef.current[`${roundIndex}-act-${i}`];
        if (nextEl && !nextEl.disabled) {
          nextEl.focus();
          return true;
        }
      }
      const actionEl = classicControlsRef.current[`${roundIndex}-action`];
      if (actionEl && !actionEl.disabled) {
        actionEl.focus();
        return true;
      }
      return false;
    }

    for (let i = pIdx - 1; i >= 0; i--) {
      const prevEl = classicControlsRef.current[`${roundIndex}-act-${i}`];
      if (prevEl && !prevEl.disabled) {
        prevEl.focus();
        return true;
      }
    }
    return false;
  };

  // Tab / Shift+Tab only circle through what can be used right now: the open
  // number fields of the live round (in bidding order while bidding) and its
  // Play / Next Round button when enabled. The page controls at the top are skipped.
  // The steppers still handle Tab between fields themselves; this takes over where
  // the browser would otherwise leave the cycle (the button, the ends, or from outside).
  useEffect(() => {
    if (!active) return; // another screen is on top: Tab belongs to that screen
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.defaultPrevented) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('.modal-backdrop')) return; // dialogs manage their own focus

      // Before the game has begun the names are editable: Tab circles through the name boxes.
      if (!namesLocked) {
        const nameBoxes = Array.from(
          document.querySelectorAll<HTMLInputElement>('input[aria-label^="Rename"]'),
        ).filter((el) => !el.disabled);
        if (nameBoxes.length > 0) {
          const at = nameBoxes.indexOf(document.activeElement as HTMLInputElement);
          const to =
            at === -1
              ? e.shiftKey
                ? nameBoxes.length - 1
                : 0
              : (at + (e.shiftKey ? -1 : 1) + nameBoxes.length) % nameBoxes.length;
          e.preventDefault();
          nameBoxes[to].focus();
          return;
        }
      }

      if (isGameFinished) return;
      const roundIdx = inProgressRoundIndex !== -1 ? inProgressRoundIndex : activeRoundIndex;
      const round = rounds[roundIdx];
      if (!round) return;

      const boxes = Array.from(
        document.querySelectorAll<HTMLButtonElement>('[role="combobox"]'),
      );
      let fields: HTMLButtonElement[];
      if (!round.started) {
        const dealerIdx = getDealerIndexForRound(roundIdx, 0, players.length);
        fields = getRoundRobinPlayers(players, dealerIdx)
          .map(({ player, playerIndex }) => {
            const named = `${player.name || `Player ${playerIndex + 1}`} Game of ${round.cards} Estimate`;
            const trimmed = `${player.name.trim() || `Player ${playerIndex + 1}`} Game of ${round.cards} Estimate`;
            return boxes.find((el) => {
              const label = el.getAttribute('aria-label') ?? '';
              return label === named || label === trimmed;
            });
          })
          .filter((el): el is HTMLButtonElement => !!el && !el.disabled);
      } else {
        fields = boxes.filter(
          (el) =>
            !el.disabled &&
            (el.getAttribute('aria-label') ?? '').endsWith(
              ` Game of ${round.cards} Actual Wins`,
            ),
        );
      }
      const action = document.querySelector<HTMLButtonElement>(
        '.round-row.is-active-round .count-action, .bento-round-card.is-active-round .btn-play-round',
      );
      const cycle: HTMLElement[] = [...fields];
      if (action && !action.disabled) cycle.push(action);
      if (cycle.length === 0) return; // nothing to cycle through: leave Tab alone

      const idx = cycle.indexOf(document.activeElement as HTMLElement);
      let next: number;
      if (idx === -1) {
        next = e.shiftKey ? cycle.length - 1 : 0;
      } else {
        next = (idx + (e.shiftKey ? -1 : 1) + cycle.length) % cycle.length;
      }
      e.preventDefault();
      cycle[next].focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, rounds, players, activeRoundIndex, inProgressRoundIndex, isGameFinished, namesLocked]);

  const handleUnlockBids = (roundIndex: number) => {
    const summary = roundSummaries[roundIndex];
    if (!summary || summary.actualsEntered > 0) return;
    setRounds((prev) =>
      prev.map((round, idx) =>
        idx === roundIndex ? { ...round, started: false } : round,
      ),
    );
  };

  useEffect(() => {
    if (!demoRunning) return;
    if (isGameFinished) {
      setDemoRunning(false);
      return;
    }
    const timer = window.setInterval(() => {
      const current = roundsRef.current;
      const next = demoStep(current, players);
      if (!next) return;
      roundsRef.current = next;
      setRounds(next);
    }, 350);
    return () => window.clearInterval(timer);
  }, [demoRunning, isGameFinished, players]);

  // Demo is only for a fresh game: once a game is in progress it is greyed out.
  const demoUnavailable =
    !demoRunning && (hasAnyRoundData || rounds.some((r) => r.started));

  const handleDemoToggle = () => {
    if (demoRunning) {
      setDemoRunning(false);
      return;
    }
    if (demoUnavailable) return;
    const names = pickDemoNames(players.length);
    setPlayers((prev) =>
      recolorPlayers(prev.map((p, i) => ({ ...p, name: names[i] }))),
    );
    setIsDemoGame(true);
    setDemoRunning(true);
  };

  // TEMPORARY (remove together with the Finish button below): jump straight to the
  // end of the game so the ending celebration can be previewed.
  const handleFinishNow = () => {
    if (isGameFinished) return;
    setDemoRunning(false);
    if (!hasAnyRoundData && !rounds.some((r) => r.started)) {
      const names = pickDemoNames(players.length);
      setPlayers((prev) =>
        recolorPlayers(prev.map((p, i) => ({ ...p, name: names[i] }))),
      );
    }
    let current = roundsRef.current;
    for (let guard = 0; guard < 5000; guard++) {
      const next = demoStep(current, players);
      if (!next) break;
      current = next;
    }
    roundsRef.current = current;
    setIsDemoGame(true);
    setRounds(current);
  };

  const handleNewGame = () => {
    setDemoRunning(false);
    if (hasAnyRoundData) {
      setConfirmNewGameOpen(true);
      return;
    }
    setRounds(createEmptyRounds(players, DEFAULT_CONFIG));
    setIsDemoGame(false);
    setGameStarted(false);
    playChime(); // new game started
  };

  const handleToggleSound = () => {
    const next = !soundOn;
    setSoundEnabled(next); // inside the click, so the browser allows audio
    setSoundOn(next);
    if (next) playChime();
  };

  const handleToggleDark = () => {
    const root = document.documentElement;
    root.classList.add('theme-anim');
    window.setTimeout(() => root.classList.remove('theme-anim'), 550);
    setDarkMode((d) => !d);
  };

  return (
    // inert: while another screen is on top, the scoreboard underneath must not take keyboard focus (Tab) or be read out
    <div className={`app-shell ${celebrating ? 'is-celebrating' : ''}`} inert={!active}>
      <Confetti active={celebrating} bursts={bursts} />
      {!isPhone && (
      <header className="topbar">
        <div className="topbar-inner">
          <a
            className="brand brand-link"
            href="/"
            title="Go to the home page"
            onClick={onExit ? (e) => { e.preventDefault(); setConfirmExitOpen(true); } : undefined}
          >
            <div className="brand-badge" aria-hidden="true">
              <span>♠</span>
              <span>♥</span>
              <span>♦</span>
              <span>♣</span>
            </div>
            <div>
              <h1 className="brand-title">Bonus Scoreboard</h1>
              <p className="brand-subtitle">
                {players.length} Players • 52-Card Deck • Starts at{' '}
                {startingCards} cards
              </p>
            </div>
          </a>

          <div className="controls-bar">
            <div className="player-count-group" role="group" aria-label="Number of players">
              <span className="player-count-label">
                <Users size={14} />
                Players
              </span>
              <div className="segmented">
                {[4, 5, 6, 7].map((count) => (
                  <button
                    key={count}
                    type="button"
                    className={`seg-btn ${players.length === count ? 'active' : ''}`}
                    onClick={() => handlePlayerCountChange(count)}
                  >
                    {count}
                  </button>
                ))}
              </div>
            </div>

            <div className="view-switch-group" role="group" aria-label="Layout view">
              <button
                type="button"
                className={`view-switch-btn ${viewMode === 'bento' ? 'active' : ''}`}
                onClick={() => setViewMode('bento')}
                aria-pressed={viewMode === 'bento'}
              >
                <LayoutGrid size={14} />
                Bento
              </button>
              <button
                type="button"
                className={`view-switch-btn ${viewMode === 'table' ? 'active' : ''}`}
                onClick={() => setViewMode('table')}
                aria-pressed={viewMode === 'table'}
              >
                <Table2 size={14} />
                Classic
              </button>
            </div>

            {adminMode && (<>
            <button
              type="button"
              className="btn"
              onClick={handleDemoToggle}
              disabled={demoUnavailable}
              title={
                demoUnavailable
                  ? 'Demo is only available at the start of a new game'
                  : 'Testing only: gives players random names, then auto-fills random valid estimates and actuals and plays through the game'
              }
            >
              <FlaskConical
                size={15}
                className={demoRunning ? 'demo-spin' : 'demo-icon'}
              />
              {demoRunning ? 'Stop Demo' : 'Demo'}
            </button>

            {/* TEMPORARY: preview the ending celebration (remove with handleFinishNow) */}
            <button
              type="button"
              className="btn"
              onClick={handleFinishNow}
              disabled={isGameFinished}
              title="Temporary: jump to the end of the game to preview the celebration"
            >
              <FastForward size={15} />
              Finish
            </button>
            </>)}

            <button
              type="button"
              className="btn btn-danger-outline"
              onClick={handleNewGame}
            >
              <Eraser size={15} className="new-game-icon" />
              Clear
            </button>

            {onExit && (
              <button type="button" className="btn" onClick={() => setConfirmExitOpen(true)}>
                Exit
              </button>
            )}

            <button
              type="button"
              className={`btn btn-icon sound-btn ${soundJustToggled ? 'just-toggled' : ''}`}
              onMouseLeave={() => setSoundJustToggled(false)}
              onBlur={() => setSoundJustToggled(false)}
              onClick={() => {
                setSoundJustToggled(true);
                const next = !soundOn;
                setSoundEnabled(next); // inside the click, so the browser allows audio
                setSoundOn(next);
                if (next) playChime(); // short preview so you can hear it is on
              }}
              aria-label={soundOn ? 'Mute sounds' : 'Turn sound on'}
              aria-pressed={soundOn}
              title={soundOn ? 'Sound and vibration on (click to mute)' : 'Sound and vibration off (click to turn on)'}
            >
              <span
                className={`theme-icon-wrap sound-icon-wrap ${soundOn ? 'is-on' : 'is-off'}`}
                aria-hidden="true"
              >
                <Volume2
                  size={16}
                  className={`theme-icon sound-on-icon ${soundOn ? 'is-visible' : ''}`}
                />
                <VolumeX
                  size={16}
                  className={`theme-icon sound-off-icon ${soundOn ? '' : 'is-visible'}`}
                />
              </span>
            </button>

            <button
              type="button"
              className="btn btn-icon"
              onClick={() => {
                // Briefly enable smooth color transitions so the whole page fades between themes.
                const root = document.documentElement;
                root.classList.add('theme-anim');
                window.setTimeout(() => root.classList.remove('theme-anim'), 550);
                setDarkMode((d) => !d);
              }}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              title={darkMode ? 'Light mode' : 'Dark mode'}
            >
              <span className="theme-icon-wrap" aria-hidden="true">
                <Sun
                  size={16}
                  className={`theme-icon theme-sun ${darkMode ? 'is-visible' : ''}`}
                />
                <Moon
                  size={16}
                  className={`theme-icon theme-moon ${darkMode ? '' : 'is-visible'}`}
                />
              </span>
            </button>
          </div>
        </div>
      </header>
      )}

      {isPhone ? (
        <PhoneView
          onExit={onExit ? () => setConfirmExitOpen(true) : undefined}
          players={players}
          rounds={rounds}
          roundSummaries={roundSummaries}
          rankedLeaderboard={leaderboard.seated}
          activeRoundIndex={activeRoundIndex}
          startingDealerIndex={0}
          isGameFinished={isGameFinished}
          namesLocked={namesLocked}
          darkMode={darkMode}
          soundOn={soundOn}
          onPlayerNameChange={handlePlayerNameChange}
          onPlayerColorChange={handlePlayerColorChange}
          onPlayerNameBlur={handlePlayerNameBlur}
          onCellValueChange={handleCellValueChange}
          onStartRound={handleStartRound}
          onCompleteRound={handleCompleteRound}
          onUnlockBids={handleUnlockBids}
          onPlayerCountChange={handlePlayerCountChange}
          onNewGame={handleNewGame}
          onToggleSound={handleToggleSound}
          onToggleDark={handleToggleDark}
          onSaveResults={() => downloadResultsImage(players, rounds, isDemoGame)}
        />
      ) : (
      <main className="main-content">
        {/* Winner Banner when all rounds are completed */}
        {isGameFinished && leaderboard.topScore > 0 && (
          <div className="winner-banner">
            <div className="winner-banner-title">
              <Crown size={20} style={{ color: 'var(--gold-text)' }} />
              <span>
                Game Complete! Winner:{' '}
                {leaderboard.ranked
                  .filter((r) => r.total === leaderboard.topScore)
                  .map((r) => r.player.name.trim() || `Player ${r.index + 1}`)
                  .join(' & ')}{' '}
                ({leaderboard.topScore} points)
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn"
                onClick={() => downloadResultsImage(players, rounds, isDemoGame)}
              >
                <Download size={15} />
                Save Results
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleNewGame}
              >
                <RotateCcw size={15} />
                Play Again
              </button>
            </div>
          </div>
        )}

        {viewMode === 'bento' ? (
          <BentoDashboard
            players={players}
            rounds={rounds}
            roundSummaries={roundSummaries}
            rankedLeaderboard={leaderboard.seated}
            celebrating={celebrating}
            topScore={leaderboard.committedTopScore}
            activeRoundIndex={activeRoundIndex}
            inProgressRoundIndex={inProgressRoundIndex}
            startingDealerIndex={0}
            isGameFinished={isGameFinished}
            namesLocked={namesLocked}
            onPlayerNameChange={handlePlayerNameChange}
            onPlayerColorChange={handlePlayerColorChange}
            onPlayerNameBlur={handlePlayerNameBlur}
            onNameEnter={() => focusFirstBidder(activeRoundIndex)}
            onCellValueChange={handleCellValueChange}
            onStartRound={handleStartRound}
            onCompleteRound={handleCompleteRound}
            onUnlockBids={handleUnlockBids}
            onClearRound={handleClearRound}
          />
        ) : (
          <>
            {/* Standings & Game Progress */}
            <section className="overview-grid" aria-label="Standings">
              <div className="standings-strip">
                {leaderboard.seated.map((item) => {
                  const committedTotal = committedStats[item.player.id]?.total ?? 0;
                  const isLeader =
                    leaderboard.committedTopScore > 0 && committedTotal === leaderboard.committedTopScore;
                  const medal =
                    isGameFinished && committedTotal > 0
                      ? getMedalTier(
                          committedTotal,
                          players.map((p) => committedStats[p.id]?.total ?? 0),
                        )
                      : null;
                  return (
                    <div
                      key={item.player.id}
                      className={`standing-card ${isLeader ? 'is-leader' : ''} ${
                        medal ? `medal-${medal}` : ''
                      }`}
                    >
                      <div className="standing-left">
                        <ColorPicker
                          color={item.player.color}
                          options={availableColorsFor(players, item.player.id)}
                          onChange={(c) => handlePlayerColorChange(item.player.id, c)}
                          disabled={namesLocked}
                          dotClassName="player-dot-sm"
                          label={`Change color for ${item.player.name.trim() || `Player ${item.index + 1}`}`}
                        />
                        {(isLeader || medal) && (
                          <div
                            className={`rank-pill ${isLeader ? '' : 'rank-pill-text'}`}
                            title={isLeader ? 'Winner' : medal === 'silver' ? '2nd place' : '3rd place'}
                          >
                            {isLeader ? (
                              <Crown size={14} />
                            ) : medal === 'silver' ? (
                              '2nd'
                            ) : (
                              '3rd'
                            )}
                          </div>
                        )}
                        <div className="standing-meta">
                          <div className="standing-name-wrap">
                            <PlayerNameInput
                              onEnter={() => focusFirstBidder(activeRoundIndex)}
                              className={`standing-name-input ${namesLocked ? 'is-locked' : ''}`}
                              value={item.player.name}
                              placeholder={`Player ${item.index + 1}`}
                              ariaLabel={`Rename ${item.player.name.trim() || `Player ${item.index + 1}`}`}
                              title={
                                namesLocked
                                  ? 'Names are locked once the game has started'
                                  : 'Click to rename player (auto-saved)'
                              }
                              disabled={namesLocked}
                              onChange={(val) =>
                                handlePlayerNameChange(item.player.id, val)
                              }
                              onBlur={() =>
                                handlePlayerNameBlur(item.player.id, item.index)
                              }
                            />
                            {!namesLocked && (
                            <Pencil
                              size={11}
                              className="standing-edit-icon"
                              aria-hidden="true"
                            />
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="standing-score mono">
                        <CountUp value={item.total} active={celebrating} />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="status-summary-card">
                <div className="status-metric">
                  <span className="status-metric-label">Current Game</span>
                  <span className="status-metric-value mono">
                    {rounds[activeRoundIndex]?.cards === 0
                      ? '0 (Blind)'
                      : `${rounds[activeRoundIndex]?.cards ?? 0} Cards`}
                  </span>
                </div>
                <div
                  style={{
                    width: 1,
                    height: 30,
                    background: 'var(--border-subtle)',
                  }}
                />
                <div className="status-metric">
                  <span className="status-metric-label">Progress</span>
                  <span className="status-metric-value mono">
                    {completedRoundsCount} / {rounds.length}
                  </span>
                </div>
              </div>
            </section>

            {/* Game progress (classic view) */}
            {(() => {
              const total = rounds.length;
              const activeSummary = roundSummaries[activeRoundIndex];
              const partial =
                !isGameFinished && activeSummary?.isPlaying ? 0.5 : 0;
              const pct = total
                ? Math.min(100, ((completedRoundsCount + partial) / total) * 100)
                : 0;
              const shown = total ? Math.round((completedRoundsCount / total) * 100) : 0;
              const cards = rounds[activeRoundIndex]?.cards;
              const barRound = rounds[activeRoundIndex];
              const barNext =
                barRound && !isGameFinished
                  ? getNextBidderIndex(
                      barRound,
                      players,
                      getDealerIndexForRound(activeRoundIndex, 0, players.length),
                    )
                  : null;
              const status = !namesLocked
                ? 'Enter player names'
                : isGameFinished
                ? 'All rounds complete'
                : activeSummary?.isPlaying
                ? `Game of ${cards} · playing`
                : barNext !== null
                ? `Game of ${cards} · ${
                    players[barNext]?.name.trim() || `Player ${barNext + 1}`
                  } bids next`
                : `Game of ${cards} · bidding`;
              return (
                <section className="game-progress" aria-label="Game progress">
                  <button
                    type="button"
                    className={`start-game-btn ${namesLocked ? 'is-started' : ''}`}
                    disabled={namesLocked}
                    onClick={() => setGameStarted(true)}
                    title={
                      namesLocked
                        ? 'Player names and colors are locked'
                        : 'Lock player names and colors and begin'
                    }
                  >
                    {namesLocked ? <Lock size={13} /> : <Play size={13} fill="currentColor" />}
                    {namesLocked ? 'Game started' : 'Start Game'}
                  </button>
                  <div className="game-progress-main">
                  <div className="game-progress-head">
                    <span className="game-progress-title">
                      {isDemoGame ? 'Demo Game progress' : 'Game progress'}
                      <span className="game-progress-status">{status}</span>
                    </span>
                    <span className="game-progress-count mono">
                      {completedRoundsCount} / {total} rounds · {shown}%
                    </span>
                  </div>
                  <div
                    className="game-progress-track"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={total}
                    aria-valuenow={completedRoundsCount}
                    aria-label={`${completedRoundsCount} of ${total} rounds completed`}
                  >
                    <div
                      className="game-progress-fill"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  </div>
                </section>
              );
            })()}

            {/* Classic Scoreboard Card */}
            <section className="board-card" aria-label="Scoreboard">
          <div className="table-scroll">
            <table
              className="score-table"
              style={{ minWidth: 82 + players.length * 204 + 170 }}
            >
              <thead>
                <tr>
                  <th className="col-game">Game of</th>
                  {players.map((player, idx) => (
                    <th key={player.id} className="player-th">
                      <div className="player-header-box">
                        <div className="player-name-row">
                          <div className="player-name-main">
                            <span
                              className="player-dot-sm"
                              style={{ background: player.color }}
                              aria-hidden="true"
                            />
                            <div className="player-name-display">
                              {player.name.trim() || `Player ${idx + 1}`}
                            </div>
                            {!isGameFinished && idx === activeNextIdx && (
                              <span
                                className="turn-dot"
                                role="img"
                                title="Bids next"
                                aria-label="Bids next"
                              />
                            )}
                          </div>
                          <div className="player-turn-line">
                            {!isGameFinished && idx === activeDealerIdx && (
                              <span className="turn-chip is-dealer-chip" title="Dealer this round (bids last)">
                                Dealer
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="player-sub-header">
                          <span>Estimate</span>
                          <span>Actual</span>
                          <span>Points</span>
                        </div>
                      </div>
                    </th>
                  ))}
                  <th className="col-count">Status</th>
                </tr>
              </thead>

              <tbody>
                {rounds.map((round, roundIndex) => {
                  const summary = roundSummaries[roundIndex];
                  const isActiveRound =
                    roundIndex === activeRoundIndex && !isGameFinished;
                  const rowDisabled = isRoundDisabled(
                    roundIndex,
                    inProgressRoundIndex,
                    activeRoundIndex,
                    isGameFinished,
                  );
                  const dealerIdx = getDealerIndexForRound(
                    roundIndex,
                    0,
                    players.length,
                  );

                  const isLiveRow =
                    isActiveRound && !rowDisabled && !summary.isRoundComplete;
                  const actualsHint = getActualsHint(summary, players.length);
                  const bidHint = getBidHint(summary, players.length);
                  const rowNextIdx =
                    isActiveRound && !rowDisabled
                      ? getNextBidderIndex(round, players, dealerIdx)
                      : null;

                  const isRedCount =
                    summary.hasForbiddenEstimateTotal ||
                    summary.isPartialForbiddenMatch;
                  const isValidCount =
                    summary.allEstimatesEntered &&
                    !summary.hasForbiddenEstimateTotal;

                  const hasRoundValues = players.some((p) => {
                    const e = round.entries[p.id];
                    return e?.estimate !== null || e?.actual !== null;
                  });

                  return (
                    <tr
                      key={round.cards}
                      aria-disabled={rowDisabled}
                      className={`round-row ${
                        isActiveRound ? 'is-active-round' : ''
                      } ${isRedCount ? 'is-danger-row' : ''} ${
                        rowDisabled ? 'is-disabled-row' : ''
                      }`}
                    >
                      {/* Game of Column */}
                      <td className="col-game">
                        <div className="game-cell">
                          <span className="game-number-badge mono">
                            {round.cards}
                          </span>
                          {hasRoundValues && !rowDisabled && !round.completed && (
                            <button
                              type="button"
                              className="round-clear-btn"
                              title={`Clear Game of ${round.cards}`}
                              aria-label={`Clear Game of ${round.cards}`}
                              onClick={() => handleClearRound(roundIndex)}
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>

                      {/* Player Cells */}
                      {players.map((player, pIdx) => {
                        const entry = round.entries[player.id] ?? {
                          estimate: null,
                          actual: null,
                        };
                        const score = calculateRoundScore(
                          entry.estimate,
                          entry.actual,
                        );
                        const isHit = isExactEstimateHit(
                          entry.estimate,
                          entry.actual,
                        );
                        const isMiss = score !== null && !isHit;
                        const isDealer = pIdx === dealerIdx;
                        const dealerAllowedToBid = canDealerBid(
                          round,
                          players,
                          dealerIdx,
                        );

                        return (
                          <td key={player.id} className="player-round-cell">
                            <div
                              className={`cell-split ${
                                isDealer ? 'is-dealer' : ''
                              } ${
                                isLiveRow
                                  ? summary.isStarted
                                    ? 'phase-play'
                                    : 'phase-bid'
                                  : ''
                              } ${
                                isActiveRound && !rowDisabled && pIdx === rowNextIdx
                                  ? 'is-turn'
                                  : ''
                              }`}
                            >
                              <div className="inputs-stack">
                                <BentoStepper
                                  label="Estimate"
                                  hideLabel
                                  compact
                                  isEstimate
                                  isDealer={isDealer}
                                  blockedValue={getBlockedBid(round, players, player.id)}
                                  disabled={
                                    !namesLocked ||
                                    rowDisabled ||
                                    summary.isStarted ||
                                    (isDealer && !dealerAllowedToBid)
                                  }
                                  disabledHint={
                                    !namesLocked ? 'Press Start Game first' : undefined
                                  }
                                  readOnly={
                                    summary.isStarted && entry.estimate !== null
                                  }
                                  max={summary.targetCount}
                                  value={entry.estimate}
                                  ariaLabel={`${
                                    player.name || `Player ${pIdx + 1}`
                                  } Game of ${round.cards} Estimate`}
                                  valueRef={(el) => {
                                    classicControlsRef.current[
                                      `${roundIndex}-est-${pIdx}`
                                    ] = el;
                                  }}
                                  onTab={(shiftKey) =>
                                    handleClassicTab(
                                      roundIndex,
                                      pIdx,
                                      'estimate',
                                      shiftKey,
                                      dealerIdx,
                                    )
                                  }
                                  onChange={(nextVal) =>
                                    handleCellValueChange(
                                      roundIndex,
                                      player.id,
                                      'estimate',
                                      nextVal,
                                    )
                                  }
                                />

                                <BentoStepper
                                  label="Actual"
                                  hideLabel
                                  compact
                                  disabled={
                                    rowDisabled ||
                                    !summary.isStarted ||
                                    summary.isRoundComplete
                                  }
                                  readOnly={summary.isRoundComplete && entry.actual !== null}
                                  max={getActualMax(summary, entry.actual)}
                                  value={entry.actual}
                                  ariaLabel={`${
                                    player.name || `Player ${pIdx + 1}`
                                  } Game of ${round.cards} Actual Wins`}
                                  valueRef={(el) => {
                                    classicControlsRef.current[
                                      `${roundIndex}-act-${pIdx}`
                                    ] = el;
                                  }}
                                  onTab={(shiftKey) =>
                                    handleClassicTab(
                                      roundIndex,
                                      pIdx,
                                      'actual',
                                      shiftKey,
                                      dealerIdx,
                                    )
                                  }
                                  onChange={(nextVal) =>
                                    handleCellValueChange(
                                      roundIndex,
                                      player.id,
                                      'actual',
                                      nextVal,
                                    )
                                  }
                                />
                              </div>

                              <div
                                className={`cell-score-box mono ${
                                  isHit ? 'is-hit' : isMiss ? 'is-miss' : ''
                                }`}
                                title={
                                  score === null
                                    ? 'Enter both Estimate and Actual'
                                    : isHit
                                    ? `Exact match! 10 + ${entry.actual} = ${score}`
                                    : `Missed estimate — actual score (${score} points)`
                                }
                              >
                                <span>
                                  {score === null
                                    ? '—'
                                    : score > 0
                                    ? `+${score}`
                                    : '0'}
                                </span>
                              </div>
                            </div>
                          </td>
                        );
                      })}

                      {/* Count Column */}
                      <td
                        className={`col-count count-cell ${
                          isRedCount
                            ? 'count-cell-danger'
                            : isValidCount
                            ? 'count-cell-valid'
                            : ''
                        }`}
                      >
                        <div
                          className={`count-box ${
                            isLiveRow ? 'is-playing-box' : ''
                          }`}
                        >
                          {isLiveRow && summary.isStarted ? (
                            <>
                              <div className="count-actuals-head">
                                <span className="count-actuals-label">
                                  Actuals
                                  {summary.actualsEntered === 0 && (
                                    <button
                                      type="button"
                                      className="count-edit-btn"
                                      title="Edit bids"
                                      aria-label="Edit bids"
                                      onClick={() => handleUnlockBids(roundIndex)}
                                    >
                                      <RotateCcw size={11} />
                                    </button>
                                  )}
                                </span>
                                <span
                                  className={`count-actuals-num mono ${actualsHint.state}`}
                                  aria-live="polite"
                                >
                                  {actualsHint.total} / {actualsHint.target}
                                  {actualsHint.state === 'exact' ? ' ✓' : ''}
                                </span>
                              </div>
                              <div
                                className={`count-actuals-bar ${
                                  actualsHint.state === 'exact'
                                    ? 'is-full'
                                    : actualsHint.state === 'over'
                                    ? 'is-over'
                                    : ''
                                }`}
                                aria-hidden="true"
                              >
                                <i
                                  style={{
                                    width: `${Math.min(
                                      100,
                                      (actualsHint.total /
                                        Math.max(1, actualsHint.target)) *
                                        100,
                                    )}%`,
                                  }}
                                />
                              </div>
                              <button
                                ref={(el) => {
                                  classicControlsRef.current[
                                    `${roundIndex}-action`
                                  ] = el;
                                }}
                                type="button"
                                className={`table-play-btn count-action ${
                                  summary.canFinishRound ? 'is-ready' : ''
                                }`}
                                disabled={!summary.canFinishRound}
                                onClick={() => handleCompleteRound(roundIndex)}
                              >
                                {summary.canFinishRound ? (
                                  roundIndex === rounds.length - 1 ? (
                                    <>
                                      <Check size={11} />
                                      Finish
                                    </>
                                  ) : (
                                    <>
                                      Next Round
                                      <ArrowRight size={11} />
                                    </>
                                  )
                                ) : (
                                  actualsHint.reason ?? 'Not ready'
                                )}
                              </button>
                            </>
                          ) : isLiveRow ? (
                            <>
                              <div className="count-actuals-head">
                                <span className="count-actuals-label">Bids</span>
                                <span
                                  className={`count-actuals-num mono ${
                                    isRedCount
                                      ? 'over'
                                      : isValidCount
                                      ? 'exact'
                                      : ''
                                  }`}
                                  aria-live="polite"
                                >
                                  {isRedCount && <AlertTriangle size={12} />}
                                  {summary.estimatesEntered === 0
                                    ? '—'
                                    : summary.estimateSum}{' '}
                                  ≠ {summary.targetCount}
                                </span>
                              </div>
                              <div
                                className={`count-actuals-bar ${
                                  isRedCount
                                    ? 'is-over'
                                    : summary.allEstimatesEntered
                                    ? 'is-full'
                                    : ''
                                }`}
                                aria-hidden="true"
                              >
                                <i
                                  style={{
                                    width: `${
                                      (summary.estimatesEntered /
                                        Math.max(1, players.length)) *
                                      100
                                    }%`,
                                  }}
                                />
                              </div>
                              <button
                                ref={(el) => {
                                  classicControlsRef.current[
                                    `${roundIndex}-action`
                                  ] = el;
                                }}
                                type="button"
                                className={`table-play-btn count-action ${
                                  summary.canStartPlay ? 'is-ready' : ''
                                }`}
                                disabled={!summary.canStartPlay}
                                onClick={() => handleStartRound(roundIndex)}
                              >
                                {summary.canStartPlay ? (
                                  <>
                                    <Play size={11} fill="currentColor" />
                                    Play
                                  </>
                                ) : (
                                  bidHint ?? 'Not ready'
                                )}
                              </button>
                            </>
                          ) : summary.isRoundComplete ? (
                            (() => {
                              // who scored the most in this round (ties list everyone)
                              const scored = players.map((pl) => ({
                                player: pl,
                                idx: players.indexOf(pl),
                                pts:
                                  calculateRoundScore(
                                    round.entries[pl.id]?.estimate ?? null,
                                    round.entries[pl.id]?.actual ?? null,
                                  ) ?? 0,
                              }));
                              const best = Math.max(...scored.map((x) => x.pts));
                              const winners = scored.filter((x) => x.pts === best);
                              const names = winners
                                .map((w) => w.player.name.trim() || `Player ${w.idx + 1}`)
                                .join(' & ');
                              return (
                                <div
                                  className="round-winner"
                                  title={`Round winner${winners.length > 1 ? 's' : ''}: ${names} (+${best})`}
                                >
                                  <span className="round-winner-dots" aria-hidden="true">
                                    {winners.slice(0, 3).map((w) => (
                                      <span
                                        key={w.player.id}
                                        className="player-dot-sm"
                                        style={{ background: w.player.color }}
                                      />
                                    ))}
                                  </span>
                                  <span className="round-winner-name">{names}</span>
                                  <span className="round-winner-pts mono">+{best}</span>
                                </div>
                              );
                            })()
                          ) : (
                            <>
                              <div className="count-main-row">
                                <span
                                  className={`count-value mono ${
                                    isRedCount
                                      ? 'danger'
                                      : isValidCount
                                      ? 'valid'
                                      : ''
                                  }`}
                                >
                                  {isRedCount && <AlertTriangle size={16} />}
                                  {isValidCount && <CheckCircle2 size={15} />}
                                  {summary.estimatesEntered === 0
                                    ? '—'
                                    : summary.estimateSum}
                                </span>

                                <span
                                  className={`count-target mono ${
                                    isRedCount ? 'danger' : ''
                                  }`}
                                >
                                  ≠ {summary.targetCount}
                                </span>
                              </div>

                              {!rowDisabled && !summary.isStarted && (
                                <button
                                  ref={(el) => {
                                    classicControlsRef.current[
                                      `${roundIndex}-action`
                                    ] = el;
                                  }}
                                  type="button"
                                  className={`table-play-btn ${
                                    summary.canStartPlay ? 'is-ready' : ''
                                  }`}
                                  disabled={!summary.canStartPlay}
                                  onClick={() => handleStartRound(roundIndex)}
                                >
                                  <Play size={11} fill="currentColor" />
                                  Play
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>

              <tfoot>
                <tr>
                  <td className="col-game total-label">Total</td>
                  {players.map((player) => {
                    const total = playerStats[player.id]?.total ?? 0;
                    const committedTotal = committedStats[player.id]?.total ?? 0;
                    const isLeader =
                      leaderboard.committedTopScore > 0 && committedTotal === leaderboard.committedTopScore;
                    return (
                      <td key={player.id} className="total-player-cell">
                        <div className="total-cell-inner">
                          <span
                            className={`total-score-pill mono ${
                              isLeader ? 'is-leader' : ''
                            }`}
                          >
                            {isLeader && <Crown size={15} />}
                            <CountUp value={total} active={celebrating} />
                          </span>
                          <span
                            className="total-bonus-note"
                            title="Finished rounds where the estimate matched the actual exactly"
                          >
                            ( {playerStats[player.id]?.hits ?? 0} Bonus )
                          </span>
                        </div>
                      </td>
                    );
                  })}
                  <td className="col-count total-count-cell mono">
                    {completedRoundsCount}/{rounds.length} done
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
          </>
        )}
      </main>
      )}

      <ConfirmModal
        open={pendingPlayerCount !== null}
        title={
          pendingPlayerCount !== null
            ? `Switch to ${pendingPlayerCount} Players?`
            : ''
        }
        message={
          pendingPlayerCount !== null
            ? `Changing from ${players.length} to ${pendingPlayerCount} players will clear all existing player names and scores. Do you want to continue?`
            : ''
        }
        confirmLabel="Yes, Clear & Switch"
        cancelLabel="No, Keep Current"
        onConfirm={() => {
          if (pendingPlayerCount !== null) {
            applyPlayerCountChange(pendingPlayerCount);
          }
          setPendingPlayerCount(null);
        }}
        onCancel={() => setPendingPlayerCount(null)}
      />

      <ConfirmModal
        open={confirmExitOpen}
        title="Exit the scoreboard?"
        message="You will go back to the home page. Your scores stay saved on this device."
        confirmLabel="Exit"
        cancelLabel="Stay"
        onConfirm={() => {
          setConfirmExitOpen(false);
          onExit?.();
        }}
        onCancel={() => setConfirmExitOpen(false)}
      />

      <ConfirmModal
        open={confirmNewGameOpen}
        title="Start a New Game?"
        message="This will clear all existing scores while keeping your player names. Do you want to continue?"
        confirmLabel="Yes, Clear Scores"
        cancelLabel="No, Keep Current"
        onConfirm={() => {
          setRounds(createEmptyRounds(players, DEFAULT_CONFIG));
          setIsDemoGame(false);
          setGameStarted(false);
          setConfirmNewGameOpen(false);
          playChime(); // new game started (confirmed)
        }}
        onCancel={() => setConfirmNewGameOpen(false)}
      />

      {!isPhone && (
        <footer className="app-footer">
          <span>&copy; {new Date().getFullYear()} Bonus Card Game by PJ4</span>
          <span className="app-footer-sep" aria-hidden="true">&middot;</span>
          <span>Your game is saved only in this browser</span>
          <span className="app-footer-sep" aria-hidden="true">&middot;</span>
          <span className="app-footer-version" title="Version running">{VERSION_LABEL}</span>
        </footer>
      )}
    </div>
  );
}
