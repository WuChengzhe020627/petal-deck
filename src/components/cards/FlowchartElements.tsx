import { useState } from "react";
import {
  BaseEdge,
  type Dimensions,
  EdgeLabelRenderer,
  getBezierPath,
  Handle,
  Position,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { useI18n } from "@/i18n";
import { cardInk, cardSurface } from "@/lib/color";
import type { CardTint } from "@/types/workspace";
import { NodeSizeGrip } from "./FlowchartSize";

export type DiagramNode = Node<{
  label: string;
  tint: CardTint;
  size: Dimensions;
  resize?: (next: Dimensions) => void;
  leaving?: boolean;
}, "step">;
export type DiagramEdge = Edge<{ select?: () => void; leaving?: boolean }, "connection">;

function Step({ data, selected, isConnectable }: NodeProps<DiagramNode>) {
  const { t } = useI18n();
  const [preview, setPreview] = useState<Dimensions>();
  const size = preview ?? data.size;
  return (
    <div
      className={`petal-flow-step petal-fixed-ink grid place-items-center rounded-[12px] border px-3 py-[7px] text-center text-[13px] font-medium text-(--ink-primary) shadow-sm [overflow-wrap:anywhere] ${
        selected ? "border-(--accent) ring-2 ring-(--accent)/15" : "border-[#E1CBD3]"
      }`}
      style={{ width: size.width, minHeight: size.height, backgroundColor: cardSurface(data.tint) }}
      data-resizing={preview ? "" : undefined}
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
      {selected && data.resize && (
        <NodeSizeGrip size={data.size} preview={setPreview} commit={data.resize} />
      )}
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
export function facingPorts(from: DiagramNode, to: DiagramNode) {
  const a = { ...from.data.size, ...from.measured };
  const b = { ...to.data.size, ...to.measured };
  const dx = to.position.x - from.position.x + (b.width - a.width) / 2;
  const dy = to.position.y - from.position.y + (b.height - a.height) / 2;
  // Compare the gaps between the facing sides, not the top-left coordinates.
  const gapX = Math.abs(dx) - (a.width + b.width) / 2;
  const gapY = Math.abs(dy) - (a.height + b.height) / 2;
  if (dy && gapY > gapX) {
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
