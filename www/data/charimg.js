// 角色卡画像映射: key = "小说名|人物名" -> www/data/charimg 下的相对路径
// 图源:
//   红楼梦/水浒传: Wikimedia Commons, 均为 Public domain:
//     红楼梦: 改琦《红楼梦图咏》(清); 《新评绣像红楼梦全传》绣像(清); 《红楼复梦》绣像(清); “史太君”绣像(清)
//     水浒传: 陈洪绶《水浒叶子》木刻(明); 歌川国芳《通俗水浒传豪杰百八人之一個》浮世绘; 月冈芳年浮世绘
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
"水浒传|公孙胜":"data/charimg/shuihu/gongsunsheng.png",
"水浒传|吴用":"data/charimg/shuihu/wuyong.gif",
"水浒传|宋江":"data/charimg/shuihu/songjiang.jpg",
"水浒传|晁盖":"data/charimg/shuihu/chaogai.jpg",
"水浒传|杨志":"data/charimg/shuihu/yangzhi.jpg",
"水浒传|林冲":"data/charimg/shuihu/linchong.jpg",
"水浒传|武松":"data/charimg/shuihu/wusong.png",
"水浒传|鲁智深":"data/charimg/shuihu/luzhishen.jpg",
"水浒传|卢俊义":"data/charimg/shuihu/lujunyi.png",
"水浒传|李逵":"data/charimg/shuihu/likui.png",
"清安录|凌安":"data/charimg/qinganlu/lingan.png",
"清安录|凌清寒":"data/charimg/qinganlu/lingqinghan.png",
"清安录|墨屠":"data/charimg/qinganlu/motu.png",
"清安录|楚灵均":"data/charimg/qinganlu/chulingjun.png",
"清安录|苏清婉":"data/charimg/qinganlu/suqingwan.png",
"清安录|苏清鸢":"data/charimg/qinganlu/suqingyuan.png",
"旧梦怪诞|林远":"data/charimg/jiumeng/linyuan.png",
"旧梦怪诞|苏清禾":"data/charimg/jiumeng/suqinghe.png",
"旧梦怪诞|老杨头":"data/charimg/jiumeng/laoyangtou.png",
"旧梦怪诞|陈猴":"data/charimg/jiumeng/chenhou.png",
"旧梦怪诞|昆子":"data/charimg/jiumeng/kunzi.png",
"旧梦怪诞|林栀":"data/charimg/jiumeng/linzhi.png",
"旧梦怪诞|陈青":"data/charimg/jiumeng/chenqing.png",
"旧梦怪诞|小萌":"data/charimg/jiumeng/xiaomeng.png",
"旧梦怪诞|黄豆":"data/charimg/jiumeng/huangdou.png"
};
