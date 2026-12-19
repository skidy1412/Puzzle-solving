import { useState, type ReactElement } from "react";
import { Modal } from "../components/Modal";
import { PixelIcon } from "../components/PixelIcon";

interface AdPopupProps {
  onClose: () => void;
}

/**
 * 复古“恭喜中奖”弹窗广告（主账户阶段自动弹出一次，可从 广告单页.txt 重新打开）。
 * 点击【领取大奖】只显示恶搞失败提示，不发起任何网络请求。
 */
export function AdPopup({ onClose }: AdPopupProps): ReactElement {
  const [claimed, setClaimed] = useState(false);

  return (
    <Modal title="★ 恭喜中奖！ ★" width={520} className="xp-ad-dialog" titleClassName="xp-ad-titlebar">
      <div className="xp-ad">
        <div className="xp-ad-top">
          <div className="xp-ad-icon">
            <PixelIcon name="gift" size={64} />
          </div>
          <div className="xp-ad-copy">
            <p className="xp-ad-headline">★ 恭喜您成为本机第 1,000,000 位访客！ ★</p>
            <p className="xp-ad-prize">限时大奖：宏远科技定制纪念 U 盘</p>
            <div className="xp-ad-codebox xp-sunken">
              <div className="xp-ad-code">
                兑奖码：<strong>797-2003-546</strong>
              </div>
            </div>
          </div>
        </div>

        {claimed && (
          <div className="xp-ad-fail" role="alert">
            很遗憾，活动已结束：奖品已被领完，兑奖失败。（错误代码 0x00A3）
          </div>
        )}

        <div className="xp-ad-actions">
          <button type="button" className="xp-btn xp-btn-primary" onClick={() => setClaimed(true)}>
            领取大奖
          </button>
          <button type="button" className="xp-btn" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </Modal>
  );
}
