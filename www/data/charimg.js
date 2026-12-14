// 角色卡画像映射: key = "小说名|人物名" -> www/data/charimg 下的相对路径
// 图源:
//   红楼梦/水浒传: AI 生成肖像(2026-12-06 替换原公有领域古典画), 与头像同一绘风
//     (半写实国风、深色水墨底、暖金轮廓光); 红楼造型按 87 版服化道口径、面孔原创,
//     水浒按原著相貌与标志物(林冲长枪/鲁智深禅杖/杨志青记等)
//   清安录: AI 生成肖像(2026-10-19), 依据 run 数据中的中立外观描述
//   旧梦怪诞: AI 生成肖像(2026-11-28), 依据原著文本的人物身份与年龄描绘
//     (林远=主角男孩/苏清禾=其母/陈猴昆子=玩伴/黄豆=黄狗), 不采用蒸馏档案里
//     被 Laguna 写串的外观字段
//     (月白长衫抱白狐/枯槁竖瞳煞纹大氅/银耳尖布衣少年/淡青纱裙玉佩等), 统一国风绘风
// data.js 重新生成不会覆盖本文件。
window.CHARIMG = {
"红楼梦|刘姥姥":"data/charimg/honglou/liulaolao.jpg",
"红楼梦|晴雯":"data/charimg/honglou/qingwen.jpg",
"红楼梦|林黛玉":"data/charimg/honglou/lindaiyu.jpg",
"红楼梦|王夫人":"data/charimg/honglou/wangfuren.jpg",
"红楼梦|王熙凤":"data/charimg/honglou/wangxifeng.jpg",
"红楼梦|秦钟":"data/charimg/honglou/qinzhong.jpg",
"红楼梦|薛宝钗":"data/charimg/honglou/xuebaochai.jpg",
"红楼梦|袭人":"data/charimg/honglou/xiren.jpg",
"红楼梦|贾宝玉":"data/charimg/honglou/jiabaoyu.jpg",
"红楼梦|贾母":"data/charimg/honglou/jiamu.jpg",
"水浒传|公孙胜":"data/charimg/shuihu/gongsunsheng.jpg",
"水浒传|吴用":"data/charimg/shuihu/wuyong.jpg",
"水浒传|宋江":"data/charimg/shuihu/songjiang.jpg",
"水浒传|晁盖":"data/charimg/shuihu/chaogai.jpg",
"水浒传|杨志":"data/charimg/shuihu/yangzhi.jpg",
"水浒传|林冲":"data/charimg/shuihu/linchong.jpg",
"水浒传|武松":"data/charimg/shuihu/wusong.jpg",
"水浒传|鲁智深":"data/charimg/shuihu/luzhishen.jpg",
"水浒传|卢俊义":"data/charimg/shuihu/lujunyi.jpg",
"水浒传|李逵":"data/charimg/shuihu/likui.jpg",
"清安录|凌安":"data/charimg/qinganlu/lingan.jpg",
"清安录|凌清寒":"data/charimg/qinganlu/lingqinghan.jpg",
"清安录|墨屠":"data/charimg/qinganlu/motu.jpg",
"清安录|楚灵均":"data/charimg/qinganlu/chulingjun.jpg",
"清安录|苏清婉":"data/charimg/qinganlu/suqingwan.jpg",
"清安录|苏清鸢":"data/charimg/qinganlu/suqingyuan.jpg",
"旧梦怪诞|林远":"data/charimg/jiumeng/linyuan.jpg",
"旧梦怪诞|苏清禾":"data/charimg/jiumeng/suqinghe.jpg",
"旧梦怪诞|老杨头":"data/charimg/jiumeng/laoyangtou.jpg",
"旧梦怪诞|陈猴":"data/charimg/jiumeng/chenhou.jpg",
"旧梦怪诞|昆子":"data/charimg/jiumeng/kunzi.jpg",
"旧梦怪诞|林栀":"data/charimg/jiumeng/linzhi.jpg",
"旧梦怪诞|陈青":"data/charimg/jiumeng/chenqing.jpg",
"旧梦怪诞|小萌":"data/charimg/jiumeng/xiaomeng.jpg",
"旧梦怪诞|黄豆":"data/charimg/jiumeng/huangdou.jpg",
"妈，既然世界明天重置……|江逾白":"data/charimg/mingri/jiangyubai.jpg",
"妈，既然世界明天重置……|顾云澜":"data/charimg/mingri/guyunlan.jpg",
"妈，既然世界明天重置……|王虎":"data/charimg/mingri/wanghu.jpg",
"妈，既然世界明天重置……|周浩":"data/charimg/mingri/zhouhao.jpg",
"妈，既然世界明天重置……|钟承":"data/charimg/mingri/zhongcheng.jpg",
"妈，既然世界明天重置……|沈泽":"data/charimg/mingri/shenze.jpg",
"妈，既然世界明天重置……|陆宇":"data/charimg/mingri/luyu.jpg",
"妈，既然世界明天重置……|小敏":"data/charimg/mingri/xiaomin.jpg",
"妈，既然世界明天重置……|王太太":"data/charimg/mingri/wangtaitai.jpg",
"妈，既然世界明天重置……|李大":"data/charimg/mingri/lida.jpg",
"妈，既然世界明天重置……|李二":"data/charimg/mingri/lier.jpg",
"宿醉|夏文嘉":"data/charimg/suzui/xiawenjia.jpg",
"宿醉|母亲":"data/charimg/suzui/mother.jpg",
"宿醉|父亲":"data/charimg/suzui/father.jpg",
"宿醉|蒋闵柔":"data/charimg/suzui/jiangminrou.jpg"
};
