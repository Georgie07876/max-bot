export interface MenuButton {
  id: string;
  label: string;
  type: 'callback' | 'url';
  value: string;
}

export interface MenuItem {
  text: string;
  parent: string | null;
  buttons: MenuButton[];
}

export type MenuMap = Record<string, MenuItem>;

/** Запись журнала изменений меню. */
export interface MenuAuditEntry {
  id: string;
  menuId: string;
  adminName: string;
  action: string;
  details: string;
  createdAt: string;
}
