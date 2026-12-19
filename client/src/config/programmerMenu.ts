/**
 * 程序员菜单扩展点（DEV-05，M1 预留空位）。
 * 后续新增程序员菜单项只需在此配置数组中追加条目，由开始菜单组件统一渲染。
 * M1 不实现任何未经用户确认的程序员功能（不提供跳关/看答案/调试面板等）。
 */
export interface ProgrammerMenuItem {
  id: string;
  label: string;
  enabled: boolean;
  action?: string;
}

export const programmerMenuItems: ProgrammerMenuItem[] = [
  { id: "placeholder", label: "（待定）", enabled: false },
];
