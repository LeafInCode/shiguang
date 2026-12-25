export type SolidStatus = 'untested' | 'observing' | 'safe' | 'reaction';

export interface SolidFoodItem {
  id: string;
  name: string;
  category: '谷物' | '蔬果' | '蛋白/易敏';
  status: SolidStatus;
  firstTriedDate?: string;
  note?: string;
  isAllergen?: boolean;
}

export const DEFAULT_SOLIDS: SolidFoodItem[] = [
  { id: 'sf-rice', name: '强化铁米粉', category: '谷物', status: 'untested' },
  { id: 'sf-pumpkin', name: '南瓜泥', category: '蔬果', status: 'untested' },
  { id: 'sf-carrot', name: '胡萝卜泥', category: '蔬果', status: 'untested' },
  { id: 'sf-broccoli', name: '西兰花泥', category: '蔬果', status: 'untested' },
  { id: 'sf-apple', name: '熟苹果泥', category: '蔬果', status: 'untested' },
  { id: 'sf-banana', name: '香蕉泥', category: '蔬果', status: 'untested' },
  { id: 'sf-egg-yolk', name: '熟鸡蛋黄', category: '蛋白/易敏', status: 'untested', isAllergen: true },
  { id: 'sf-beef', name: '牛肉泥（补铁）', category: '蛋白/易敏', status: 'untested' },
  { id: 'sf-cod', name: '鳕鱼泥', category: '蛋白/易敏', status: 'untested', isAllergen: true },
  { id: 'sf-wheat', name: '软烂碎面', category: '谷物', status: 'untested', isAllergen: true },
  { id: 'sf-tofu', name: '嫩豆腐', category: '蛋白/易敏', status: 'untested', isAllergen: true },
  { id: 'sf-peanut', name: '稀释花生酱', category: '蛋白/易敏', status: 'untested', isAllergen: true },
];
