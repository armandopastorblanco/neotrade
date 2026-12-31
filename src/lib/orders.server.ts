import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Tables } from "@/integrations/supabase/types";
import { freeTrades, isComplete, matchOrders, type PlacedOrder } from "@/lib/order-match";
import { WAITING } from "@/lib/orders";
import { computeBook, titleKey, type Movement } from "@/lib/portfolio/compute";
import { saleSignalsSchema } from "@/lib/sales";
import type { Direction } from "@/lib/trading";

type Ticket = Tables<"order_tickets">;

const asPlaced = (t: Ticket): PlacedOrder => ({ ...t, direction: t.direction as Direction });

async function loadWaiting(userId: string) {
  const [tickets, executions] = await Promise.all([
    supabaseAdmin
      .from("order_tickets")
      .select("*")
      .eq("user_id", userId)
      .in("status", [...WAITING])
      .order("created_at")
      .limit(1000),
    readExecutions(userId),
  ]);
  if (tickets.error) throw tickets.error;
  return { tickets: tickets.data, executions };
}

async function readExecutions(userId: string) {
  const rows: { movement_id: string; ticket_id: string }[] = [];
  for (;;) {
    const { data, error } = await supabaseAdmin
      .from("order_executions")
      .select("movement_id, ticket_id")
      .eq("user_id", userId)
      .order("movement_id")
      .range(rows.length, rows.length + 999);
    if (error) throw error;
    if (data.length === 0) return rows;
    rows.push(...data);
  }
}

/** The database refuses a movement that already confirms another order. */
async function link(userId: string, rows: { movement_id: string; ticket_id: string }[]) {
  if (rows.length === 0) return;
  const { error } = await supabaseAdmin
    .from("order_executions")
    .insert(rows.map((row) => ({ ...row, user_id: userId })));
  if (error) throw error;
}

/**
 * Looks for the execution of every placed order among the imported movements. Linking comes first
 * and the ticket last, so a sync cut in between finishes the work the next time.
 */
export async function confirmOrders(userId: string, movements: Movement[]): Promise<void> {
  const { tickets, executions } = await loadWaiting(userId);
  if (tickets.length === 0) return;
  const matches = matchOrders(
    tickets.map(asPlaced),
    movements,
    new Set(executions.map((e) => e.movement_id)),
  );
  const found = [...matches].flatMap(([ticket_id, match]) =>
    match.state === "found" ? [{ ticket_id, movement_id: match.movementId }] : [],
  );
  await link(userId, found);
  const all = [...executions, ...found];
  for (const ticket of tickets) await settle(ticket, all, movements);
}

/** Confirms an order with the movement its owner just typed, without waiting for an import. */
export async function executeTicket(
  userId: string,
  ticketId: string,
  movementId: string,
  movements: Movement[],
) {
  return linkMovements(userId, { ticketId, chosen: [movementId], declined: [] }, movements);
}

/** Whether an order still waits for this kind of movement. */
export async function isWaitingFor(
  userId: string,
  ticketId: string,
  movement: Pick<Movement, "kind" | "ticker" | "currency">,
): Promise<boolean> {
  const { tickets } = await loadWaiting(userId);
  const ticket = tickets.find((t) => t.id === ticketId);
  return (
    ticket !== undefined &&
    ticket.direction === movement.kind &&
    ticket.ticker === movement.ticker &&
    ticket.currency === movement.currency
  );
}

/** Links what the owner chose, and remembers what they said is something else. */
export async function linkMovements(
  userId: string,
  { ticketId, chosen, declined }: { ticketId: string; chosen: string[]; declined: string[] },
  movements: Movement[],
): Promise<{ error: "gone" | null }> {
  const { tickets, executions } = await loadWaiting(userId);
  const ticket = tickets.find((t) => t.id === ticketId);
  if (!ticket) return { error: "gone" };
  const free = new Set(
    freeTrades(asPlaced(ticket), movements, new Set(executions.map((e) => e.movement_id))).map(
      (m) => m.id,
    ),
  );
  if (chosen.some((id) => !free.has(id))) return { error: "gone" };
  if (declined.length > 0) {
    const { error } = await supabaseAdmin
      .from("order_tickets")
      .update({
        declined_movement_ids: [...new Set([...ticket.declined_movement_ids, ...declined])],
      })
      .eq("id", ticketId)
      .eq("user_id", userId);
    if (error) throw error;
  }
  const rows = chosen.map((movement_id) => ({ movement_id, ticket_id: ticketId }));
  await link(userId, rows);
  await settle(ticket, [...executions, ...rows], movements);
  return { error: null };
}

/** Orders these movements execute, read before the movements change or go. */
export async function ticketsOf(userId: string, movementIds: string[]): Promise<string[]> {
  const tickets = new Set<string>();
  for (let i = 0; i < movementIds.length; i += 100) {
    const { data, error } = await supabaseAdmin
      .from("order_executions")
      .select("ticket_id")
      .eq("user_id", userId)
      .in("movement_id", movementIds.slice(i, i + 100));
    if (error) throw error;
    data.forEach((row) => tickets.add(row.ticket_id));
  }
  return [...tickets];
}

/**
 * Works out again what executed these orders, after one of their movements was changed, removed or
 * replaced by its imported line. An order left without any waits again.
 */
export async function refreshExecutions(
  userId: string,
  ticketIds: string[],
  movements: Movement[],
): Promise<void> {
  if (ticketIds.length === 0) return;
  const [tickets, executions] = await Promise.all([
    supabaseAdmin.from("order_tickets").select("*").eq("user_id", userId).in("id", ticketIds),
    readExecutions(userId),
  ]);
  if (tickets.error) throw tickets.error;
  const now = new Date().toISOString();
  for (const ticket of tickets.data) {
    const { executed, price, executedOn } = executionOf(ticket.id, executions, movements);
    const complete = executed > 0 && isComplete(ticket.quantity, executed);
    const wasComplete = ticket.status === "confirme";
    if (wasComplete && !complete && ticket.sell_card_id) {
      const { error } = await supabaseAdmin
        .from("sell_cards")
        .update({ answer: null, answered_kinds: [], updated_at: now })
        .eq("id", ticket.sell_card_id)
        .eq("user_id", userId);
      if (error) throw error;
    }
    const { error } = await supabaseAdmin
      .from("order_tickets")
      .update({
        status: complete ? "confirme" : executed > 0 ? "partiel" : "passe",
        executed_quantity: executed,
        executed_price: price,
        executed_on: executedOn,
        closed_at: complete ? (ticket.closed_at ?? now) : null,
        updated_at: now,
      })
      .eq("id", ticket.id)
      .eq("user_id", userId);
    if (error) throw error;
  }
}

/** What the movements linked to an order add up to. */
function executionOf(
  ticketId: string,
  executions: { movement_id: string; ticket_id: string }[],
  movements: Movement[],
) {
  const ids = new Set(executions.filter((e) => e.ticket_id === ticketId).map((e) => e.movement_id));
  const trades = movements.filter((m) => m.id && ids.has(m.id));
  const executed = trades.reduce((sum, m) => sum + (m.quantity ?? 0), 0);
  const paid = trades.reduce((sum, m) => {
    const price = m.price ?? (m.quantity ? Math.abs(m.amount ?? 0) / m.quantity : 0);
    return sum + price * (m.quantity ?? 0);
  }, 0);
  const days = trades.flatMap((m) => m.occurred_at?.slice(0, 10) ?? []).sort();
  return {
    executed,
    price: paid > 0 && executed > 0 ? paid / executed : null,
    executedOn: days.at(-1) ?? null,
  };
}

/** Brings an order, its opportunity and its position in line with the movements linked to it. */
async function settle(
  ticket: Ticket,
  executions: { movement_id: string; ticket_id: string }[],
  movements: Movement[],
) {
  const { executed, price, executedOn } = executionOf(ticket.id, executions, movements);
  if (executed <= ticket.executed_quantity) return;
  const now = new Date().toISOString();

  // Once only: a level the owner changes afterwards must not come back with the rest of the order.
  if (ticket.executed_quantity === 0) {
    if (ticket.opportunity_id) {
      const { error } = await supabaseAdmin.from("opportunity_statuses").upsert(
        {
          user_id: ticket.user_id,
          opportunity_id: ticket.opportunity_id,
          status: "suivie",
          updated_at: now,
        },
        { onConflict: "user_id,opportunity_id" },
      );
      if (error) throw error;
    }
    const position = computeBook(movements).open.find((p) => titleKey(p) === titleKey(ticket));
    // Closed since, or closed and opened again: these levels were for another position.
    if (position && executedOn && position.openedOn <= executedOn) {
      const row = {
        user_id: ticket.user_id,
        ticker: ticket.ticker,
        currency: ticket.currency,
        opened_on: position.openedOn,
        updated_at: now,
      };
      const options = { onConflict: "user_id,ticker,currency" };
      if (ticket.stop_price !== null) {
        const { error } = await supabaseAdmin
          .from("position_stops")
          .upsert({ ...row, stop_price: ticket.stop_price }, options);
        if (error) throw error;
      }
      if (ticket.target_price !== null) {
        const { error } = await supabaseAdmin
          .from("position_targets")
          .upsert({ ...row, target_price: ticket.target_price }, options);
        if (error) throw error;
      }
    }
  }

  const complete = isComplete(ticket.quantity, executed);
  if (complete && ticket.direction === "vente" && ticket.sell_card_id) {
    const card = await supabaseAdmin
      .from("sell_cards")
      .select("signals")
      .eq("id", ticket.sell_card_id)
      .eq("user_id", ticket.user_id)
      .maybeSingle();
    if (card.error) throw card.error;
    const kinds = (saleSignalsSchema.safeParse(card.data?.signals).data ?? []).map((s) => s.kind);
    const { error } = await supabaseAdmin
      .from("sell_cards")
      .update({ answer: "vendue", answered_kinds: kinds, updated_at: now })
      .eq("id", ticket.sell_card_id)
      .eq("user_id", ticket.user_id);
    if (error) throw error;
  }
  const { error } = await supabaseAdmin
    .from("order_tickets")
    .update({
      status: complete ? "confirme" : "partiel",
      executed_quantity: executed,
      executed_price: price,
      executed_on: executedOn,
      ...(complete && { closed_at: now }),
      updated_at: now,
    })
    .eq("id", ticket.id)
    .eq("user_id", ticket.user_id);
  if (error) throw error;
}
