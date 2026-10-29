import { and, asc, eq, lte } from "drizzle-orm";
import type { Db } from "../db/client";
import { inventoryItems } from "../db/schema";
import { conflict, notFound } from "../lib/errors";
import { compact, first } from "./types";

type ItemInput = {
  item_name: string;
  sku: string;
  unit: string;
  stock_quantity: number;
  reorder_threshold: number;
  is_active: boolean;
};

async function ensureUniqueSku(db: Db, sku: string) {
  if (first(await db.select({ id: inventoryItems.id }).from(inventoryItems).where(eq(inventoryItems.sku, sku)))) {
    throw conflict("Inventory SKU already exists");
  }
}

export const listItems = (db: Db) => db.select().from(inventoryItems).orderBy(asc(inventoryItems.itemName));

export async function createItem(db: Db, data: Omit<ItemInput, "is_active">, createdBy: string) {
  await ensureUniqueSku(db, data.sku);
  const [row] = await db
    .insert(inventoryItems)
    .values({
      itemName: data.item_name,
      sku: data.sku,
      unit: data.unit,
      stockQuantity: data.stock_quantity,
      reorderThreshold: data.reorder_threshold,
      createdBy,
    })
    .returning();
  return row;
}

export async function updateItem(db: Db, id: string, data: Partial<ItemInput>) {
  const item = first(await db.select().from(inventoryItems).where(eq(inventoryItems.id, id)));
  if (!item) throw notFound("Inventory item not found");
  if (data.sku !== undefined && data.sku !== item.sku) await ensureUniqueSku(db, data.sku);
  const values = compact({
    itemName: data.item_name,
    sku: data.sku,
    unit: data.unit,
    stockQuantity: data.stock_quantity,
    reorderThreshold: data.reorder_threshold,
    isActive: data.is_active,
  });
  if (Object.keys(values).length === 0) return item;
  const [row] = await db.update(inventoryItems).set(values).where(eq(inventoryItems.id, id)).returning();
  return row;
}

export const listLowStock = (db: Db) =>
  db
    .select()
    .from(inventoryItems)
    .where(and(eq(inventoryItems.isActive, true), lte(inventoryItems.stockQuantity, inventoryItems.reorderThreshold)))
    .orderBy(asc(inventoryItems.itemName));


