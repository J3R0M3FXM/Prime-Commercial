/** Customer-facing menu blueprint. Existing replies are never overwritten. */
export const SECRETARY_STARTER_ID = 'prime_menu_v1_main';
const branches: [string, string, string?][] = [
  ['main', 'Main Menu'],
  ['inquiry', 'INQUIRY', 'main'],
  ['prices', 'Price List', 'inquiry'],
  ['premiums', 'Premiums', 'prices'], ['essentials', 'Essentials', 'prices'],
  ['boosters', 'Boosters', 'prices'], ['enhancers', 'Enhancers', 'prices'],
  ['operations', 'Operations', 'inquiry'],
  ['warehouses', 'Warehouses', 'operations'], ['hours', 'Operating Hours', 'operations'],
  ['area', 'Service Area', 'operations'], ['couriers', 'Couriers', 'operations'],
  ['payments', 'Accepted Payments', 'operations'],
  ['services', 'Other Services', 'inquiry'],
  ['app_dev', 'App Development', 'services'], ['security', 'Security Integration', 'services'],
  ['payment_api', 'Payment Integration', 'services'], ['other_api', 'Other API Integrations', 'services'],
  ['connect', 'CONNECT WITH US', 'main'], ['x', 'Follow us on X', 'connect'],
  ['group', 'Join our Group', 'connect'],
  ['ordering', 'ORDERING', 'main'], ['place', 'Place an Order', 'ordering'],
  ['manual', 'Manual', 'place'], ['app', 'Prime Core App', 'place'],
  ['status', 'Check Order Status', 'ordering'], ['cancel', 'Cancel Order', 'ordering'],
];
export function createSecretaryStarter() {
  const id = (key: string) => 'prime_menu_v1_' + key;
  return branches.map(([key, name, parent]) => {
    const children = branches.filter(row => row[2] === key);
    return {
      id: id(key), name, active: true, triggerType: 'callback' as const,
      triggerValue: 'prime-menu-v1:' + key, matchMode: 'exact' as const, priority: 100,
      responseText: children.length ? (key === 'main' ? 'Welcome to PRIME. How can we help you?' : name + '\nChoose an option below.') : '',
      mediaUrl: '',
      buttons: [
        ...children.map(([child, label]) => ({id: child, text: label, action: 'flow' as const, response: '', url: '', targetFlowId: id(child)})),
        ...(parent ? [{id: 'back', text: 'Back', action: 'flow' as const, response: '', url: '', targetFlowId: id(parent)}] : []),
        ...(parent && parent !== 'main' ? [{id: 'home', text: 'Main Menu', action: 'flow' as const, response: '', url: '', targetFlowId: id('main')}] : []),
      ],
    };
  });
}

export function secretaryLevelLabel(depth: number) {
  return depth === 0 ? 'Main Menu' : depth === 1 ? 'Submenu' : depth === 2 ? 'Sub-submenu' : `Sub-submenu · Level ${depth + 1}`;
}

type LinkedMenu = {id: string; buttons: {action: string; targetFlowId: string}[]};
export function secretaryMenuPath(flows: LinkedMenu[], root: string, target: string): string[] {
  const queue = [[root]], visited = new Set<string>();
  for (let index = 0; index < queue.length; index++) {
    const path = queue[index], id = path[path.length - 1];
    if (visited.has(id)) continue;
    visited.add(id);
    if (id === target) return path;
    for (const button of flows.find(flow => flow.id === id)?.buttons || []) {
      if (button.action === 'flow' && !visited.has(button.targetFlowId)) queue.push([...path, button.targetFlowId]);
    }
  }
  return [];
}

export function secretaryMenuProblems(flows: (LinkedMenu & {name: string; active: boolean; responseText: string; mediaUrl: string})[], root: string) {
  const pending = [root], visited = new Set<string>(), problems: string[] = [];
  while (pending.length) {
    const id = pending.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    const flow = flows.find(item => item.id === id);
    if (!flow) { problems.push('Missing submenu'); continue; }
    if (!flow.active || (!flow.responseText.trim() && !flow.mediaUrl.trim())) problems.push(flow.name);
    for (const button of flow.buttons) if (button.action === 'flow') pending.push(button.targetFlowId);
  }
  return problems;
}
