import { Card, rankLabel, suitSymbol } from "../game/types";

interface Props {
  card?: Card;
  faceDown?: boolean;
  small?: boolean;
  disabled?: boolean;
  selected?: boolean;
  highlight?: boolean;
  onClick?: () => void;
}

export default function CardView({
  card,
  faceDown,
  small,
  disabled,
  selected,
  highlight,
  onClick,
}: Props) {
  const classes = ["card"];
  if (small) classes.push("card-small");
  if (faceDown || !card) classes.push("card-back");
  if (disabled) classes.push("card-disabled");
  if (selected) classes.push("card-selected");
  if (highlight) classes.push("card-highlight");
  if (card && (card.suit === "H" || card.suit === "D")) classes.push("card-red");
  if (card && card.suit === "S" && card.rank === 12) classes.push("card-qs");
  if (card && card.suit === "H" && card.rank === 7) classes.push("card-lucky");

  if (faceDown || !card) {
    return <div className={classes.join(" ")} />;
  }
  return (
    <button
      type="button"
      className={classes.join(" ")}
      onClick={onClick}
      disabled={disabled && !onClick}
    >
      <span className="card-corner">
        {rankLabel(card.rank)}
        <em>{suitSymbol(card.suit)}</em>
      </span>
      <span className="card-pip">{suitSymbol(card.suit)}</span>
    </button>
  );
}
