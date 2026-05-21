const express = require("express");

const app = express();
const port = Number(process.env.PORT || 4000);

const PRIORITY_STEP_MS = 30_000;
const TYPE_BASE_PRIORITY = {
  billing: 40,
  technical: 50,
};

const tickets = new Map();
const queueOrder = [];
const agents = new Map();

let nextTicketNumber = 1;
let nextAgentNumber = 1;

app.use(express.json());
app.use((request, response, next) => {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (request.method === "OPTIONS") {
    response.sendStatus(204);
    return;
  }

  next();
});

function getPriority(ticket, now = Date.now()) {
  const waitedSteps = Math.floor((now - ticket.createdAt) / PRIORITY_STEP_MS);
  return ticket.initialPriority + waitedSteps;
}

function sortByPriority(left, right, now = Date.now()) {
  const priorityDelta = getPriority(right, now) - getPriority(left, now);
  if (priorityDelta !== 0) {
    return priorityDelta;
  }

  if (left.createdAt !== right.createdAt) {
    return left.createdAt - right.createdAt;
  }

  return left.id.localeCompare(right.id);
}

function buildQueueView() {
  const now = Date.now();
  return queueOrder.map((ticketId, index) => {
    const ticket = tickets.get(ticketId);

    return {
      id: ticket.id,
      createdAt: ticket.createdAt,
      ticketType: ticket.ticketType,
      initialPriority: ticket.initialPriority,
      currentPriority: getPriority(ticket, now),
      displacementCount: ticket.displacementCount,
      currentStatus: ticket.currentStatus,
      queuePosition: index + 1,
      locked: ticket.displacementCount >= 3,
    };
  });
}

function rebalanceQueue() {
  const now = Date.now();
  const previousOrder = [...queueOrder];
  const previousPositions = new Map(previousOrder.map((ticketId, index) => [ticketId, index]));
  const desiredOrder = [...previousOrder].sort((leftId, rightId) => {
    const left = tickets.get(leftId);
    const right = tickets.get(rightId);
    return sortByPriority(left, right, now);
  });

  const lockedIds = new Set(
    previousOrder.filter((ticketId) => {
      const ticket = tickets.get(ticketId);
      return ticket && ticket.displacementCount >= 3;
    }),
  );

  const nextOrder = Array(previousOrder.length).fill(null);
  const lockedInOrder = previousOrder.filter((ticketId) => lockedIds.has(ticketId));

  for (const ticketId of lockedInOrder) {
    const preferredIndex = previousPositions.get(ticketId);

    if (nextOrder[preferredIndex] === null) {
      nextOrder[preferredIndex] = ticketId;
      continue;
    }

    const fallbackIndex = nextOrder.findIndex((entry) => entry === null);
    if (fallbackIndex !== -1) {
      nextOrder[fallbackIndex] = ticketId;
    }
  }

  const unlockedIds = desiredOrder.filter((ticketId) => !lockedIds.has(ticketId));
  let nextIndex = 0;

  for (const ticketId of unlockedIds) {
    while (nextIndex < nextOrder.length && nextOrder[nextIndex] !== null) {
      nextIndex += 1;
    }

    if (nextIndex < nextOrder.length) {
      nextOrder[nextIndex] = ticketId;
      nextIndex += 1;
    }
  }

  const finalOrder = nextOrder.filter(Boolean);

  for (let index = 0; index < finalOrder.length; index += 1) {
    const ticketId = finalOrder[index];
    const ticket = tickets.get(ticketId);
    const previousIndex = previousPositions.get(ticketId);

    if (typeof previousIndex === "number" && index > previousIndex && ticket.displacementCount < 3) {
      ticket.displacementCount += 1;
    }
  }

  queueOrder.length = 0;
  queueOrder.push(...finalOrder);
}

function serializeTicket(ticket, index, now = Date.now()) {
  return {
    id: ticket.id,
    createdAt: ticket.createdAt,
    ticketType: ticket.ticketType,
    initialPriority: ticket.initialPriority,
    currentPriority: getPriority(ticket, now),
    displacementCount: ticket.displacementCount,
    currentStatus: ticket.currentStatus,
    assignedAgentId: ticket.assignedAgentId,
    assignedAt: ticket.assignedAt,
    queuePosition: index + 1,
    locked: ticket.displacementCount >= 3,
  };
}

function queueSnapshot() {
  rebalanceQueue();
  const now = Date.now();
  return queueOrder.map((ticketId, index) => serializeTicket(tickets.get(ticketId), index, now));
}

function addAgent({ name, specialization }) {
  const agent = {
    id: `A-${String(nextAgentNumber).padStart(3, "0")}`,
    name,
    specialization,
    availability: "available",
    activeTicketId: null,
    assignedTicketIds: [],
  };

  nextAgentNumber += 1;
  agents.set(agent.id, agent);
  return agent;
}

function serializeAgent(agent) {
  return {
    id: agent.id,
    name: agent.name,
    specialization: agent.specialization,
    availability: agent.availability,
    activeTicketId: agent.activeTicketId,
    assignedTicketIds: [...agent.assignedTicketIds],
  };
}

function getHeadQueueBlocker() {
  const queue = queueSnapshot();
  if (queue.length === 0) {
    return null;
  }

  const headTicket = queue[0];
  const hasMatchingAvailableAgent = [...agents.values()].some(
    (agent) => agent.specialization === headTicket.ticketType && agent.availability === "available",
  );

  if (hasMatchingAvailableAgent) {
    return null;
  }

  return {
    reason: "waiting_for_matching_agent",
    message: `First ticket ${headTicket.id} requires a ${headTicket.ticketType} agent and must wait.`,
    ticketId: headTicket.id,
    ticketType: headTicket.ticketType,
  };
}

function dashboardSnapshot() {
  return {
    tickets: queueSnapshot(),
    agents: [...agents.values()].map(serializeAgent),
    queueBlocker: getHeadQueueBlocker(),
  };
}

function closeAgentActiveTicket(agent) {
  if (!agent.activeTicketId) {
    return;
  }

  const activeTicket = tickets.get(agent.activeTicketId);
  if (activeTicket) {
    activeTicket.currentStatus = "resolved";
  }

  agent.activeTicketId = null;
}

addAgent({ name: "Billing Agent 1", specialization: "billing" });
addAgent({ name: "Technical Agent 1", specialization: "technical" });

app.get("/health", (_, response) => {
  response.json({ status: "ok" });
});

app.get("/admin/overview", (_, response) => {
  response.json(dashboardSnapshot());
});

app.get("/tickets", (_, response) => {
  response.json({ tickets: queueSnapshot() });
});

app.get("/agents", (_, response) => {
  response.json({ agents: [...agents.values()].map(serializeAgent), queueBlocker: getHeadQueueBlocker() });
});

app.get("/tickets/:id", (request, response) => {
  const ticket = tickets.get(request.params.id);

  if (!ticket) {
    response.status(404).json({ message: "Ticket not found" });
    return;
  }

  const snapshot = queueSnapshot();
  const current = snapshot.find((entry) => entry.id === ticket.id);
  response.json({ ticket: current });
});

app.post("/tickets", (request, response) => {
  const requestedType = String(request.body?.ticketType || "").toLowerCase();
  const ticketType = requestedType === "technical" ? "technical" : "billing";
  const ticket = {
    id: `T-${String(nextTicketNumber).padStart(4, "0")}`,
    createdAt: Date.now(),
    ticketType,
    initialPriority: TYPE_BASE_PRIORITY[ticketType],
    displacementCount: 0,
    currentStatus: "waiting",
    assignedAgentId: null,
    assignedAt: null,
  };

  nextTicketNumber += 1;
  tickets.set(ticket.id, ticket);
  queueOrder.push(ticket.id);
  const queue = queueSnapshot();
  const current = queue.find((entry) => entry.id === ticket.id);

  response.status(201).json({ ticket: current, tickets: queue });
});

app.post("/agents", (request, response) => {
  const specializationInput = String(request.body?.specialization || "").toLowerCase();
  const specialization = specializationInput === "technical" ? "technical" : specializationInput === "billing" ? "billing" : null;

  if (!specialization) {
    response.status(400).json({ message: "specialization must be billing or technical" });
    return;
  }

  const nameInput = String(request.body?.name || "").trim();
  const name = nameInput || `${specialization === "billing" ? "Billing" : "Technical"} Agent ${nextAgentNumber}`;
  const agent = addAgent({ name, specialization });

  response.status(201).json({ agent: serializeAgent(agent), agents: [...agents.values()].map(serializeAgent) });
});

app.patch("/agents/:id/availability", (request, response) => {
  const agent = agents.get(request.params.id);

  if (!agent) {
    response.status(404).json({ message: "Agent not found" });
    return;
  }

  const availabilityInput = String(request.body?.availability || "").toLowerCase();
  const availability = availabilityInput === "busy" ? "busy" : availabilityInput === "available" ? "available" : null;

  if (!availability) {
    response.status(400).json({ message: "availability must be available or busy" });
    return;
  }

  if (availability === "available") {
    closeAgentActiveTicket(agent);
  }

  agent.availability = availability;
  response.json({ agent: serializeAgent(agent), agents: [...agents.values()].map(serializeAgent), queueBlocker: getHeadQueueBlocker() });
});

app.post("/assignments/next", (request, response) => {
  const agentId = String(request.body?.agentId || "");
  const agent = agents.get(agentId);

  if (!agent) {
    response.status(404).json({ message: "Agent not found" });
    return;
  }

  if (agent.availability !== "available") {
    response.status(409).json({ message: "Agent must be available before assignment" });
    return;
  }

  const queue = queueSnapshot();
  if (queue.length === 0) {
    response.status(409).json({ message: "No waiting tickets in queue" });
    return;
  }

  const headTicket = tickets.get(queue[0].id);

  if (headTicket.ticketType !== agent.specialization) {
    response.status(409).json({
      message: `Head ticket ${headTicket.id} requires ${headTicket.ticketType} specialization and cannot be bypassed`,
      queueBlocker: getHeadQueueBlocker(),
    });
    return;
  }

  queueOrder.shift();
  headTicket.currentStatus = "assigned";
  headTicket.assignedAgentId = agent.id;
  headTicket.assignedAt = Date.now();

  agent.availability = "busy";
  agent.activeTicketId = headTicket.id;
  agent.assignedTicketIds.push(headTicket.id);

  response.json({
    assignment: {
      ticketId: headTicket.id,
      agentId: agent.id,
      assignedAt: headTicket.assignedAt,
    },
    ...dashboardSnapshot(),
  });
});

app.listen(port, () => {
  // eslint-disable-next-line no-console
  console.log(`Ticket queue backend running on http://localhost:${port}`);
});