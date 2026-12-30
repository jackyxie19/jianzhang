export const APP_NAME = '简账';
export const APP_VERSION = '1.0.0';
export const STORAGE_KEY = 'jianzhang:v1';
export const BACKUP_KEY = 'jianzhang:corrupt';

export const PLATFORMS = [
  { id: 'wechat', name: '微信支付', short: '微信', color: '#2f9e63' },
  { id: 'alipay', name: '支付宝', short: '支付宝', color: '#3f7fd9' },
  { id: 'bank', name: '银行卡', short: '银行卡', color: '#68717b' },
  { id: 'applepay', name: 'Apple Pay', short: 'Apple Pay', color: '#242a25' },
  { id: 'cash', name: '现金', short: '现金', color: '#a77a38' },
  { id: 'other', name: '其他', short: '其他', color: '#848b81' },
];

export const PLATFORM_MAP = Object.fromEntries(PLATFORMS.map((platform) => [platform.id, platform]));

export const CATEGORY_COLORS = [
  '#c75b39',
  '#3f7d8c',
  '#c28a3d',
  '#6e8b5b',
  '#a65e76',
  '#c24c4c',
  '#736f94',
  '#8c6b3e',
  '#3f78a8',
  '#b0685c',
  '#7c8177',
  '#5d7e71',
];

export const CATEGORY_ICONS = [
  'food',
  'coffee',
  'transit',
  'car',
  'plane',
  'shopping',
  'basket',
  'ticket',
  'music',
  'health',
  'home',
  'book',
  'phone',
  'gift',
  'pet',
  'sport',
  'baby',
  'beauty',
  'wallet',
  'dots',
];

export const DEFAULT_CATEGORIES = [
  {
    id: 'food',
    name: '餐饮',
    icon: 'food',
    color: '#c75b39',
    keywords: [
      '餐', '饭', '外卖', '美团', '饿了么', '麦当劳', '肯德基', '星巴克', '瑞幸',
      '咖啡', '奶茶', '火锅', '烧烤', '小吃', '面馆', '米粉', '食堂', '早餐', '午餐',
      '晚餐', '烘焙', '面包', '蛋糕', '甜品', '必胜客', '海底捞', '喜茶', '霸王茶姬',
      '蜜雪冰城', '餐厅', '饭店', '酒楼', '零食',
    ],
  },
  {
    id: 'transit',
    name: '交通',
    icon: 'transit',
    color: '#3f7d8c',
    keywords: [
      '滴滴', '出租', '打车', '地铁', '公交', '高铁', '火车', '机票', '航空', '加油',
      '中石化', '中石油', '停车', '过路费', 'ETC', '单车', '哈啰', '曹操', '高德打车',
      'T3', '充电', '车票', '机场', '代驾',
    ],
  },
  {
    id: 'shopping',
    name: '购物',
    icon: 'shopping',
    color: '#c28a3d',
    keywords: [
      '淘宝', '天猫', '京东', '拼多多', '唯品会', '得物', '抖音商城', '商场', '服饰',
      '衣服', '鞋', '包', '数码', '苹果', 'Apple Store', '华为', '小米', '家电', '家具',
      '家居', '化妆品', '首饰', 'Amazon', '宜家', '无印良品',
    ],
  },
  {
    id: 'daily',
    name: '日用',
    icon: 'basket',
    color: '#6e8b5b',
    keywords: [
      '超市', '便利店', '盒马', '山姆', '沃尔玛', '永辉', '华润万家', '全家', '罗森',
      '7-11', '日用', '纸巾', '洗衣', '清洁', '洗护', '水果', '买菜', '生鲜', '叮咚',
      '朴朴', '美团买菜', '菜市场',
    ],
  },
  {
    id: 'fun',
    name: '娱乐',
    icon: 'ticket',
    color: '#a65e76',
    keywords: [
      '电影', '影院', '游戏', 'Steam', '会员', '视频', '音乐', '演出', '门票', 'KTV',
      '密室', '剧本杀', '酒吧', '桌游', '演唱会', '展览', '旅游', '景区', '健身', '运动',
    ],
  },
  {
    id: 'health',
    name: '医疗',
    icon: 'health',
    color: '#c24c4c',
    keywords: ['医院', '医药', '药房', '药店', '挂号', '体检', '诊所', '牙科', '医疗', '保健'],
  },
  {
    id: 'home',
    name: '住房',
    icon: 'home',
    color: '#736f94',
    keywords: ['房租', '租金', '物业', '水电', '电费', '水费', '燃气', '宽带', '维修', '装修'],
  },
  {
    id: 'study',
    name: '学习',
    icon: 'book',
    color: '#8c6b3e',
    keywords: [
      '课程', '培训', '学费', '书店', '书', '教材', '考试', '教育', '知识付费', '得到',
      '极客时间', '网课',
    ],
  },
  {
    id: 'phone',
    name: '通讯',
    icon: 'phone',
    color: '#5d7e71',
    keywords: ['话费', '流量', '中国移动', '中国联通', '中国电信', '手机充值', '通讯'],
  },
  {
    id: 'social',
    name: '人情',
    icon: 'gift',
    color: '#b0685c',
    keywords: ['礼物', '红包', '转账', '份子', '请客', '人情', '赠送', '微信红包', '婚礼', '礼金'],
  },
  {
    id: 'other',
    name: '其他',
    icon: 'dots',
    color: '#7c8177',
    keywords: [],
  },
];

export const DEFAULT_BUDGET = 0;
