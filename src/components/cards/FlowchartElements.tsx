import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  Handle,
  Position,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
  type XYPosition,
} from "@xyflow/react";
import { useI18n } from "@/i18n";
import { cardInk, cardSurface } from "@/lib/color";
import type { CardTint } from "@/types/workspace";

export type DiagramNode = Node<{ label: string; tint: CardTint; leaving?: boolean }, "step">;
export type DiagramEdge = Edge<{ select?: () => void; leaving?: boolean }, "connection">;

export const NODE_WIDTH = 128;
export const NODE_HEIGHT = 42;

function Step({ data, selected, isConnectable }: NodeProps<DiagramNode>) {
  const { t } = useI18n();
  return (
    <div
      className={`petal-fixed-ink grid place-items-center rounded-[12px] border px-3 py-2 text-center text-[13px] font-medium text-(--ink-primary) shadow-sm transition-colors [overflow-wrap:anywhere] ${
        selected ? "border-(--accent) ring-2 ring-(--accent)/15" : "border-[#E1CBD3]"
      }`}
      style={{ width: NODE_WIDTH, minHeight: NODE_HEIGHT, backgroundColor: cardSurface(data.tint) }}
      data-ink={cardInk(data.tint)}
      data-find-ignore={data.leaving ? "" : undefined}
    >
      {data.label ? (
        <span data-find-text className={isConnectable ? "" : "nopan select-text cursor-text"}>
          {data.label}
        </span>
      ) : (
        <span data-find-ignore className="text-(--ink-muted)">
          {t("flowchartCard.node")}
        </span>
      )}
      {Object.values(Position).map((position) => (
        <Handle
          key={position}
          id={position}
          type="source"
          position={position}
          isConnectable={isConnectable}
          aria-hidden={!isConnectable}
          className={isConnectable ? "" : "opacity-0"}
        />
      ))}
    </div>
  );
}

function Connection(props: EdgeProps<DiagramEdge>) {
  const [path, x, y] = getBezierPath(props);
  return (
    <>
      <BaseEdge
        path={path}
        markerStart={props.markerStart}
        markerEnd={props.markerEnd}
        style={props.style}
      />
      {props.label && (
        <EdgeLabelRenderer>
          <div
            data-find-text={!props.data?.leaving ? "" : undefined}
            data-find-ignore={props.data?.leaving ? "" : undefined}
            data-leaving={props.data?.leaving}
            onClick={props.data?.select}
            style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
            className={`nopan nodrag absolute pointer-events-auto max-w-32 px-1.5 py-0.5 rounded-[8px] bg-(--card-surface) text-center text-[11.5px] [overflow-wrap:anywhere] ${
              props.data?.select ? "cursor-pointer" : "select-text cursor-text"
            } ${props.selected ? "text-(--accent-hover)" : "text-(--ink-body)"}`}
          >
            {props.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

// Choose the facing ports as nodes move, so reversing an edge or swapping
// two nodes does not send arrows through the middle of the labels.
export function facingPorts(from: XYPosition, to: XYPosition) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dy) > Math.max(0, Math.abs(dx) - NODE_WIDTH + NODE_HEIGHT)) {
    return {
      sourceHandle: dy > 0 ? Position.Bottom : Position.Top,
      targetHandle: dy > 0 ? Position.Top : Position.Bottom,
    };
  }
  return {
    sourceHandle: dx > 0 ? Position.Right : Position.Left,
    targetHandle: dx > 0 ? Position.Left : Position.Right,
  };
}

export const nodeTypes = { step: Step };
export const edgeTypes = { connection: Connection };
