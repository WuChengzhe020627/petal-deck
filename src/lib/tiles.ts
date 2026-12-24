import type { TileData } from "@/types/workspace";

// A null ID always identifies the original root fields. Never swap their
// contents with another item's fields or copy arbitrary metadata between them.
export function orderedTiles<T>(data: TileData<T>) {
  const items: { id: string | null; value: T }[] =
    (data.additional ?? []).map(value => ({ id: value.id, value }));
  items.splice(data.primaryIndex ?? 0, 0, { id: null, value: data });
  return items;
}

export function setTileOrder<T>(data: TileData<T>, order: (string | null)[]): TileData<T> {
  const byId = new Map(data.additional?.map(item => [item.id, item]));
  return {
    ...data,
    primaryIndex: order.indexOf(null),
    additional: order.flatMap(id => id === null ? [] : [byId.get(id)!]),
  };
}
