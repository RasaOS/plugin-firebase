// The bus contract this bridge speaks is a pinned copy in vendor/bus-contract/ (its provenance and the file's
// sha256 are in bus-contract.pin; a test fails if they drift apart). Its one dependency is zod.
// Every path the bridge touches comes from that copy's own path tables.
import * as contract from "../vendor/bus-contract/index.js";

// Kept under the name the rest of the code and the tests use for "the contract module".
export const galt = contract;
export const BUS_CONTRACT_VERSION = contract.BUS_CONTRACT_VERSION;

export const PATHS = {
  commands: contract.PATHS.commands,
  results: contract.PATHS.results,
  cancel: contract.PATHS.cancel,
  claims: contract.CLAIM_PATHS.all,
  claim: contract.CLAIM_PATHS.forTask,
  cancelFor: contract.CANCEL_PATHS.forTask,
  events: contract.EVENT_PATHS.events,
  nodeInfo: contract.NODE_PATHS.nodeInfo,
  nodePresence: contract.NODE_PATHS.nodePresence,
  nodeRuntime: contract.NODE_PATHS.nodeRuntime,
};
