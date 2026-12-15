import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { MenuRepository } from './menu.repository';
import type { MenuAuditEntry, MenuButton, MenuItem, MenuMap } from './menu.types';

export type { MenuButton, MenuItem, MenuMap } from './menu.types';

@Injectable()
export class MenuService implements OnModuleInit {
  private readonly logger = new Logger(MenuService.name);

  constructor(private readonly menuRepository: MenuRepository) {}

  async onModuleInit(): Promise<void> {
    const total = await this.menuRepository.countPages();
    this.logger.log(`Меню в БД: ${total} шт.`);
    if (total === 0) {
      this.logger.warn(
        'Таблица меню пуста. Выполните: npm run db:seed',
      );
    }
  }

  async getAll(): Promise<MenuMap> {
    return this.menuRepository.findAllAsMap();
  }

  async getMenu(id: string): Promise<MenuItem | null> {
    return this.menuRepository.findById(id);
  }

  async findParentMenuId(callbackValue: string): Promise<string | null> {
    return this.menuRepository.findParentMenuId(callbackValue);
  }

  async updateMenuText(
    menuId: string,
    text: string,
    adminName = 'admin',
  ): Promise<void> {
    const menu = await this.menuRepository.findById(menuId);
    if (!menu) throw new Error(`Меню "${menuId}" не найдено`);
    if (menu.text === text) return;
    await this.menuRepository.updateText(menuId, text);
    await this.audit(menuId, adminName, 'update_menu_text', {
      oldText: menu.text,
      newText: text,
    });
  }

  async addMenu(
    id: string,
    text: string,
    parent: string | null,
    adminName = 'admin',
  ): Promise<void> {
    const existing = await this.menuRepository.findById(id);
    if (existing) throw new Error(`Меню "${id}" уже существует`);
    await this.menuRepository.createPage(id, text, parent);
    await this.audit(id, adminName, 'create_menu', { text, parent });
  }

  async deleteMenu(id: string, adminName = 'admin'): Promise<void> {
    const menu = await this.menuRepository.findById(id);
    if (!menu) throw new Error(`Меню "${id}" не найдено`);
    await this.menuRepository.deletePage(id);
    await this.audit(id, adminName, 'delete_menu', {
      text: menu.text,
      parent: menu.parent,
      buttons: menu.buttons.map((b) => b.label),
    });
  }

  async addButton(
    menuId: string,
    label: string,
    type: 'callback' | 'url',
    value: string,
    adminName = 'admin',
  ): Promise<MenuButton> {
    const menu = await this.menuRepository.findById(menuId);
    if (!menu) throw new Error(`Меню "${menuId}" не найдено`);
    const btn = await this.menuRepository.createButton(
      menuId,
      label,
      type,
      value,
    );
    await this.audit(menuId, adminName, 'add_button', { button: btn });
    return btn;
  }

  async updateButton(
    menuId: string,
    btnId: string,
    label: string,
    type: 'callback' | 'url',
    value: string,
    adminName = 'admin',
  ): Promise<void> {
    const menu = await this.menuRepository.findById(menuId);
    if (!menu) throw new Error(`Меню "${menuId}" не найдено`);
    const before = await this.menuRepository.findButton(menuId, btnId);
    await this.menuRepository.updateButton(menuId, btnId, label, type, value);
    await this.audit(menuId, adminName, 'update_button', {
      buttonId: btnId,
      before,
      after: { label, type, value },
    });
  }

  async deleteButton(
    menuId: string,
    btnId: string,
    adminName = 'admin',
  ): Promise<void> {
    const menu = await this.menuRepository.findById(menuId);
    if (!menu) throw new Error(`Меню "${menuId}" не найдено`);
    const before = await this.menuRepository.findButton(menuId, btnId);
    await this.menuRepository.deleteButton(menuId, btnId);
    await this.audit(menuId, adminName, 'delete_button', { button: before });
  }

  async moveButton(
    menuId: string,
    btnId: string,
    direction: 'up' | 'down',
    adminName = 'admin',
  ): Promise<void> {
    await this.menuRepository.moveButton(menuId, btnId, direction);
    await this.audit(menuId, adminName, 'move_button', {
      buttonId: btnId,
      direction,
    });
  }

  async getAuditLog(limit = 100): Promise<MenuAuditEntry[]> {
    return this.menuRepository.findAudit(limit);
  }

  /** Аудит не должен ломать основную операцию. */
  private async audit(
    menuId: string,
    adminName: string,
    action: string,
    details: unknown,
  ): Promise<void> {
    try {
      await this.menuRepository.logAudit(
        menuId,
        adminName,
        action,
        JSON.stringify(details),
      );
    } catch (e: unknown) {
      this.logger.warn(
        `Не удалось записать аудит меню "${menuId}": ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }
}
