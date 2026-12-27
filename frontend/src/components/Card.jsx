import cardBackImg from "../assets/card-back.jpg";

const RED = ["♥", "♦"];

export default function Card({ card, onClick, selected, disabled, isTrump = false, size = "md", faceDown }) {
  const isRed = RED.includes(card?.suit);
  const sizes = {
    xxs: { width: 42, height: 60, rankSize: 12, miniSuitSize: 10, suitSize: 18 },
    xs: { width: 48, height: 68, rankSize: 14, miniSuitSize: 11, suitSize: 21 },
    sm: { width: 46, height: 64, rankSize: 12, miniSuitSize: 10, suitSize: 18 },
    table: { width: 54, height: 74, rankSize: 14, miniSuitSize: 11, suitSize: 21 },
    md: { width: 62, height: 88, rankSize: 16, miniSuitSize: 12, suitSize: 26 },
    lg: { width: 70, height: 100, rankSize: 18, miniSuitSize: 14, suitSize: 28 },
  };
  const sz = sizes[size] || sizes.md;

  if (faceDown) return (
    <div style={{
      width: sz.width, height: sz.height, borderRadius: 8, flexShrink: 0,
      backgroundImage: `url(${cardBackImg})`,
      backgroundSize: "cover",
      backgroundPosition: "center",
      border: "1.5px solid #262626",
      boxShadow: "0 3px 10px rgba(0,0,0,0.5)",
      overflow: "hidden",
    }} />
  );

  const bg = selected
    ? "linear-gradient(180deg, #fef9c3 0%, #fde68a 100%)"
    : isTrump
      ? "linear-gradient(180deg, #c2f97c 0%, #8de049 100%)"
      : "linear-gradient(180deg, #ffffff 0%, #f3f4f6 100%)";

  const border = selected
    ? "2px solid #facc15"
    : isTrump
      ? "1.5px solid #4ade80"
      : "1.5px solid #d1d5db";

  const shadow = selected
    ? "0 0 0 3px rgba(250, 204, 21, 0.75), 0 0 22px rgba(250, 204, 21, 0.75), 0 8px 20px rgba(0,0,0,0.45)"
    : isTrump
      ? "0 0 14px rgba(132, 224, 69, 0.55), 0 3px 10px rgba(0,0,0,0.4)"
      : "0 3px 10px rgba(0,0,0,0.38)";

  const textColor = isRed ? "#dc2626" : "#111827";

  return (
    <button onClick={onClick} disabled={disabled} style={{
      width: sz.width, height: sz.height, borderRadius: 8, flexShrink: 0,
      background: bg,
      border,
      display: "flex", flexDirection: "column", alignItems: "center",
      justifyContent: "space-between", padding: "4px 5px",
      boxShadow: shadow,
      transform: selected ? "translateY(-10px)" : disabled ? "none" : "translateY(0)",
      opacity: disabled ? 0.38 : 1,
      cursor: disabled ? "not-allowed" : "pointer",
      transition: "all 0.15s", position: "relative",
    }}>
      <div style={{
        display: "flex", flexDirection: "column", alignItems: "center",
        alignSelf: "flex-start", lineHeight: 0.95,
      }}>
        <span style={{ fontSize: sz.rankSize, fontWeight: 800, color: textColor }}>{card.rank}</span>
        <span style={{ fontSize: sz.miniSuitSize, color: textColor }}>{card.suit}</span>
      </div>
      <span style={{ fontSize: sz.suitSize, color: textColor, lineHeight: 1 }}>{card.suit}</span>
      <span style={{
        fontSize: sz.rankSize - 2, fontWeight: 700, alignSelf: "flex-end",
        color: textColor, lineHeight: 1, transform: "rotate(180deg)", opacity: 0.85,
      }}>{card.rank}</span>
    </button>
  );
}
