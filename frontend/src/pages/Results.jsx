import { useState, useEffect } from "react";
import socket from "../socket";
import Card from "../components/Card";
import { playApplauseSound, playCardSound, unlockAudio } from "../utils/soundEffects";

const RIBBON_COLORS = ["#f0c96b", "#4ade80", "#60a5fa", "#f87171", "#c084fc", "#fb923c"];

export default function Results({ result, session, onPlayAgain, onGoHome }) {
  const [revealCount, setRevealCount] = useState(0);

  if (!result) return null;
  const { winner, tens, tricks, wonCards, teamNames, forcedEnd } = result;

  const teamNameA = teamNames?.A || "Team A";
  const teamNameB = teamNames?.B || "Team B";
  const winnerName = winner === "A" ? teamNameA : winner === "B" ? teamNameB : "";

  const winnerAllCards = winner ? (wonCards?.[winner] || []) : [];
  const winnerTens = winnerAllCards.filter(c => c?.rank === "10");
  const showcaseCards = winnerTens.length > 0 ? winnerTens : winnerAllCards.slice(0, 4);

  useEffect(() => {
    if (forcedEnd || !winner) return;
    unlockAudio();
    playApplauseSound();

    if (showcaseCards.length === 0) return;
    setRevealCount(0);
    const timers = showcaseCards.map((_, idx) =>
      setTimeout(() => {
        setRevealCount(idx + 1);
        playCardSound();
      }, (idx + 1) * 550)
    );
    return () => timers.forEach(clearTimeout);
  }, [forcedEnd, winner, showcaseCards.length]);

  const handleLeaveRoom = () => {
    socket.emit("leave_room", { roomCode: session.roomCode });
    if (onGoHome) onGoHome();
  };

  return (
    <div className="results-page">
      {!forcedEnd && winner && (
        <div className="results-confetti-layer" aria-hidden="true">
          {Array.from({ length: 32 }).map((_, i) => (
            <span
              key={i}
              className="confetti-ribbon"
              style={{
                left: `${(i * 3.1 + (i % 5) * 1.7) % 100}%`,
                backgroundColor: RIBBON_COLORS[i % RIBBON_COLORS.length],
                animationDelay: `${(i % 8) * 0.28}s`,
                animationDuration: `${2.6 + (i % 4) * 0.55}s`,
              }}
            />
          ))}
        </div>
      )}

      <div className="results-card">
        <div className="results-layout-grid">
          <div className="results-left-col">
            <div className="results-trophy">{forcedEnd ? "🃏" : "🏆"}</div>
            <div className="results-title">
              {forcedEnd ? "Game Ended" : `${winnerName} Wins!`}
            </div>

            <div className="results-scores">
              {["A", "B"].map(t => {
                const tName = t === "A" ? teamNameA : teamNameB;
                return (
                  <div key={t} className={`results-score-row${t === winner && !forcedEnd ? " winner" : ""}`}>
                    <span className={`results-team-name${t === winner && !forcedEnd ? " winner" : ""}`}>
                      {tName} {t === winner && !forcedEnd ? "🏆" : ""}
                    </span>
                    <div className="results-team-stats">
                      <span>{tens?.[t] ?? 0} 🔟</span>
                      <span>{tricks?.[t] ?? 0}T</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="results-right-col">
            {!forcedEnd && winner && showcaseCards.length > 0 && (
              <div className={`results-tens-showcase${revealCount >= showcaseCards.length ? " all-revealed" : ""}`}>
                <div className="results-tens-label">
                  {winnerTens.length > 0 ? "Winning 10s" : "Winning Cards"}
                </div>
                <div className="results-tens-row">
                  {showcaseCards.map((card, idx) => (
                    <div
                      key={card.id || idx}
                      className={`results-ten-item${idx < revealCount ? " visible" : ""}`}
                    >
                      <Card card={card} size="sm" isTrump={winnerTens.length > 0} disabled />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="results-btns">
              {session.role !== "spectator" ? (
                <>
                  <button className="results-primary-btn" onClick={onPlayAgain}>
                    Play Again →
                  </button>
                  <button className="results-secondary-btn" onClick={handleLeaveRoom}>
                    Back to Home
                  </button>
                </>
              ) : (
                <button className="results-secondary-btn" onClick={handleLeaveRoom}>
                  Back to Home
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
