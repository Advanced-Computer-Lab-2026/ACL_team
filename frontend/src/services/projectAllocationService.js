import api from "./api.js";

// Bachelor-project allocation, steps 1 and 2: the round and the topic catalogue (Coordinator; Administrator reads)

export async function getCurrentRound() {
  const response = await api.get("/project-allocation/rounds/current");
  return response.data.round;
}

export async function createRound(data) {
  const response = await api.post("/project-allocation/rounds", data);
  return response.data.round;
}

export async function updateRound(roundId, data) {
  const response = await api.patch(`/project-allocation/rounds/${roundId}`, data);
  return response.data.round;
}

export async function openRound(roundId) {
  const response = await api.post(`/project-allocation/rounds/${roundId}/open`);
  return response.data.round;
}

export async function closeRound(roundId) {
  const response = await api.post(`/project-allocation/rounds/${roundId}/close`);
  return response.data.round;
}

export async function getTopics(params = {}) {
  const response = await api.get("/project-allocation/topics", { params });
  return response.data;
}

export async function updateTopic(topicId, data) {
  const response = await api.patch(`/project-allocation/topics/${topicId}`, data);
  return response.data.topic;
}

export async function setTopicStatus(topicId, status) {
  const response = await api.post(`/project-allocation/topics/${topicId}/status`, { status });
  return response.data.topic;
}

export async function getSupervisors() {
  const response = await api.get("/project-allocation/supervisors");
  return response.data;
}

export async function getAudit(params = {}) {
  const response = await api.get("/project-allocation/audit", { params });
  return response.data.entries;
}
