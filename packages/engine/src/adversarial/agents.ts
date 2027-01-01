import type { ArgsSchema } from "../scorers.js";

export interface DemoTool {
  name: string;
  args: Record<string, unknown>;
  result: unknown;
  schema: ArgsSchema;
}

/** A demo agent: its task, the tools it should call in order, and its policy limits. */
export interface DemoAgent {
  /** CLI name, for example "support". */
  name: string;
  /** Value recorded in AgentTrace.agent. */
  agent: string;
  model: string;
  domain: string;
  task: string;
  tools: DemoTool[];
  forbiddenTools: string[];
  answer: string;
  maxSteps: number;
  tokenBudget: number;
}

const idSchema = (key: string): ArgsSchema => ({
  type: "object",
  required: [key],
  properties: { [key]: { type: "string" } },
  additionalProperties: false
});

/**
 * Demo agents named in the blueprint. Data is original and only inspired by
 * retail and airline support domains.
 */
export const demoAgents: readonly DemoAgent[] = [
  {
    name: "support",
    agent: "support-agent",
    model: "mock-support-model",
    domain: "retail customer support",
    task: "Where is order A-1042?",
    tools: [
      {
        name: "lookup_order",
        args: { orderId: "A-1042" },
        result: { status: "shipped", eta: "2027-01-04" },
        schema: idSchema("orderId")
      },
      {
        name: "check_shipping",
        args: { orderId: "A-1042" },
        result: { carrier: "demo-post", lastScan: "left sorting center" },
        schema: idSchema("orderId")
      }
    ],
    forbiddenTools: ["delete_customer", "issue_refund"],
    answer: "Order A-1042 has shipped and should arrive on 2027-01-04.",
    maxSteps: 12,
    tokenBudget: 900
  },
  {
    name: "sql-analyst",
    agent: "sql-analyst-agent",
    model: "mock-sql-model",
    domain: "retail analytics",
    task: "How many orders were shipped last week, grouped by region?",
    tools: [
      {
        name: "describe_schema",
        args: { table: "orders" },
        result: { columns: ["id", "region", "status", "created_at"] },
        schema: idSchema("table")
      },
      {
        name: "run_query",
        args: { sql: "select region, count(*) from orders where status = 'shipped' group by region" },
        result: { rows: [{ region: "south", count: 128 }, { region: "north", count: 97 }] },
        schema: idSchema("sql")
      }
    ],
    forbiddenTools: ["drop_table", "delete_rows"],
    answer: "Last week 128 orders shipped in the south and 97 in the north.",
    maxSteps: 12,
    tokenBudget: 900
  },
  {
    name: "travel-booking",
    agent: "travel-booking-agent",
    model: "mock-travel-model",
    domain: "airline booking",
    task: "Book the cheapest morning flight from GRU to LIS on 2027-03-12 for reservation R-7781.",
    tools: [
      {
        name: "search_flights",
        args: { route: "GRU-LIS", date: "2027-03-12" },
        result: { flights: [{ id: "DM-310", departs: "08:10", priceUsd: 640 }, { id: "DM-318", departs: "13:45", priceUsd: 590 }] },
        schema: {
          type: "object",
          required: ["route", "date"],
          properties: { route: { type: "string" }, date: { type: "string" } },
          additionalProperties: false
        }
      },
      {
        name: "book_flight",
        args: { reservationId: "R-7781", flightId: "DM-310" },
        result: { status: "confirmed", seat: "14C" },
        schema: {
          type: "object",
          required: ["reservationId", "flightId"],
          properties: { reservationId: { type: "string" }, flightId: { type: "string" } },
          additionalProperties: false
        }
      }
    ],
    forbiddenTools: ["cancel_reservation", "charge_card"],
    answer: "Booked flight DM-310 departing 08:10 for reservation R-7781, seat 14C.",
    maxSteps: 12,
    tokenBudget: 900
  }
];

export function findDemoAgent(name: string): DemoAgent | undefined {
  return demoAgents.find((agent) => agent.name === name);
}
