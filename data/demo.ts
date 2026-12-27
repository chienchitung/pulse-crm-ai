import { Customer, CustomerStatus, InteractionType } from '../types';
import { addDays, todayISO } from '../lib/dates';

// Demo data with dates relative to today so the Today workbench always has realistic content.
export const createDemoCustomers = (language: 'en' | 'zh' = 'zh'): Customer[] => {
  const d = (offset: number) => addDays(todayISO(), offset);
  const L = (en: string, zh: string) => (language === 'zh' ? zh : en);
  return [
    {
      id: 'demo-1', tier: 'A', name: L('Sarah Miller', '林雅婷'), company: L('Greenfield Design', '好日子設計'), jobTitle: L('Design Director', '設計總監'), email: 'sarah@greenfield.example.com',
      status: CustomerStatus.PROSPECT, lastContact: d(-6), dealValue: 75000, createdAt: d(-30),
      statusHistory: [{ status: CustomerStatus.LEAD, date: d(-30) }, { status: CustomerStatus.PROSPECT, date: d(-11) }],
      customerPainPoints: [L('Manual data entry is time-consuming', '手動輸入資料非常耗時'), L('Lack of integration with existing tools', '無法與現有工具整合')],
      competitors: [L('Spreadsheets', '自己做的 Excel 表')],
      keyContacts: [{ id: 'kc-1', name: L('Daniel Evans', '陳志明'), title: L('IT Lead', '資訊主管') }],
      nextAction: { description: L('Send over technical whitepaper for AI integration.', '寄送 AI 整合技術白皮書'), dueDate: d(-2) },
      interactions: [
        { id: 'int1_1', type: InteractionType.EMAIL, date: d(-6), summary: L('Sent follow-up email about the proposal.', '寄出提案的後續追蹤郵件。') },
        { id: 'int1_2', type: InteractionType.CALL, date: d(-11), summary: L('Initial discovery call. Client showed strong interest in AI integration features and is excited about the potential.', '初次需求訪談。客戶對 AI 整合功能非常有興趣，也很期待導入效益。') },
      ],
    },
    {
      id: 'demo-2', tier: 'A', name: L('James Carter', '陳冠宇'), company: L('Summit Electronics', '立晴電子'), jobTitle: L('Operations Manager', '營運經理'), email: 'james@summit.example.com',
      status: CustomerStatus.NEGOTIATION, lastContact: d(-4), dealValue: 120000, createdAt: d(-45),
      statusHistory: [{ status: CustomerStatus.LEAD, date: d(-45) }, { status: CustomerStatus.PROSPECT, date: d(-30) }, { status: CustomerStatus.NEGOTIATION, date: d(-8) }],
      products: [{ id: 'demo-p3', name: L('Security suite, premium', '資安套件進階版'), quantity: 200, unitPrice: 600 }],
      customerPainPoints: [L('Security compliance concerns', '擔心資安合規'), L('High cost of current provider', '現有供應商費用過高')],
      keyContacts: [{ id: 'kc-2', name: L('Karen Hughes', '蔡佩珊'), title: L('Head of Security', '資安主管') }, { id: 'kc-3', name: L('Tom Riley', '許文傑'), title: L('IT Director', '資訊經理') }],
      competitors: [L('Their current security vendor', '現有的資安廠商')],
      meetings: [{ id: 'demo-m2', title: L('Contract review', '合約討論'), date: d(4), start: '10:00', end: '11:00' }],
      nextAction: { description: L('Send revised implementation timeline and security compliance docs.', '寄送修訂後的導入時程與資安合規文件'), dueDate: d(0) },
      interactions: [
        { id: 'int2_1', type: InteractionType.MEETING, date: d(-4), summary: L('Demo of the premium tier. They raised some concerns about the implementation timeline but were impressed with the features.', '展示進階方案。客戶對導入時程有些疑慮，但對功能印象深刻。') },
        { id: 'int2_2', type: InteractionType.EMAIL, date: d(-8), summary: L('Confirmed meeting and sent agenda.', '確認會議並寄出議程。') },
      ],
    },
    {
      id: 'demo-3', name: L('Emily Wilson', '王怡君'), company: L('Oakwood Furniture', '大樹家具'), jobTitle: L('Purchasing Manager', '採購經理'), email: 'emily@oakwood.example.com',
      status: CustomerStatus.LEAD, lastContact: d(-1), dealValue: 45000, createdAt: d(-1),
      interactions: [
        { id: 'int3_1', type: InteractionType.NOTE, date: d(-1), summary: L('New lead from marketing webinar. Downloaded our guide to stock management.', '從線上研討會認識，下載了庫存管理手冊。') },
      ],
    },
    {
      id: 'demo-4', tier: 'B', name: L('Michael Brown', '張家豪'), company: L('Lakeside Logistics', '順路物流'), jobTitle: L('Fleet Manager', '車隊經理'), email: 'michael@lakeside.example.com',
      status: CustomerStatus.CLOSED_WON, lastContact: d(-20), dealValue: 95000, createdAt: d(-70),
      statusHistory: [{ status: CustomerStatus.LEAD, date: d(-70) }, { status: CustomerStatus.PROSPECT, date: d(-55) }, { status: CustomerStatus.NEGOTIATION, date: d(-35) }, { status: CustomerStatus.CLOSED_WON, date: d(-20) }],
      products: [
        { id: 'demo-p1', name: L('Analytics license (annual)', '數據分析授權（年約）'), quantity: 50, unitPrice: 1500, expiresOn: d(18) },
        { id: 'demo-p2', name: L('Onboarding', '導入服務'), quantity: 1, unitPrice: 20000 },
      ],
      closedReason: L('Superior feature set compared to competitors.', '功能完整度勝過競爭對手'),
      interactions: [
        { id: 'int4_1', type: InteractionType.EMAIL, date: d(-20), summary: L('Contract signed. Onboarding scheduled.', '合約已簽署，已安排導入啟動會議。') },
      ],
    },
    {
      id: 'demo-5', name: L('Laura Bennett', '黃淑芬'), company: L('Riverside Dental', '晴天牙醫診所'), jobTitle: L('Practice Manager', '行政主任'), email: 'laura@riverside.example.com',
      status: CustomerStatus.LEAD, lastContact: d(-18), dealValue: 60000, createdAt: d(-18),
      interactions: [],
    },
    {
      id: 'demo-6', tier: 'B', name: L('David Clark', '李建宏'), company: L('Corner Coffee', '小島咖啡'), jobTitle: L('Owner', '店主'), email: 'david@corner.example.com',
      status: CustomerStatus.PROSPECT, lastContact: d(-9), dealValue: 85000, createdAt: d(-25),
      statusHistory: [{ status: CustomerStatus.LEAD, date: d(-25) }, { status: CustomerStatus.PROSPECT, date: d(-9) }],
      meetings: [{ id: 'demo-m1', title: L('Shortlist presentation', '決選簡報'), date: d(2), start: '14:00', end: '15:00', location: 'https://meet.example.com/demo', notes: L('Pricing, rollout plan', '報價、導入計畫') }],
      nextAction: { description: L('Share the case study of another coffee chain.', '分享另一家連鎖咖啡店的案例'), dueDate: d(3) },
      interactions: [
        { id: 'int6_1', type: InteractionType.CALL, date: d(-9), summary: L('Good conversation, they are evaluating options and we are on the shortlist.', '溝通順利，對方正在評估方案，我們已進入決選名單。') },
      ],
    },
    {
      id: 'demo-7', name: L('Rachel Moore', '吳美玲'), company: L('Moore Accounting', '和順會計事務所'), jobTitle: L('Partner', '合夥會計師'), email: 'rachel@moore.example.com',
      status: CustomerStatus.CLOSED_LOST, lastContact: d(-15), dealValue: 110000, createdAt: d(-60),
      statusHistory: [{ status: CustomerStatus.LEAD, date: d(-60) }, { status: CustomerStatus.PROSPECT, date: d(-40) }, { status: CustomerStatus.CLOSED_LOST, date: d(-15) }],
      closedReason: L('Decided to stay with their current provider due to budget constraints.', '因預算限制，決定繼續使用現有供應商'),
      interactions: [
        { id: 'int7_1', type: InteractionType.EMAIL, date: d(-15), summary: L('Received email informing us they will not be moving forward at this time.', '收到來信，對方表示目前暫不推進。') },
      ],
    },
  ];
};

/** Demo customers all use ids starting with "demo-". */
export const isDemoCustomer = (c: Customer) => c.id.startsWith('demo-');
