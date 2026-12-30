import type { NodeView, ServerState } from '../lib/view.ts';
import type { NodeState } from '../lib/state.ts';

// Short enough for a box on the map.
export const SHORT: Record<NodeState, string> = {
  running: 'Running', starting: 'Starting', attention: 'Needs attention', 'not-started': 'Not started',
  unexpected: 'On, not configured', off: 'Off',
};

export const isBad = ({ state }: NodeView) => state === 'attention' || state === 'not-started' || state === 'unexpected';

// Whether what the page shows of this server is true right now.
export const isCurrent = (server: ServerState) => server.reachable && server.problem === null;
