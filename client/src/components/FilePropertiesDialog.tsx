import type { ReactElement } from "react";
import type { GameFile } from "../api/types";
import { fileModifiedLabel, fileSizeLabel, fileTypeLabel } from "../lib/files";
import { Modal } from "./Modal";
import { PixelIcon, iconForFile } from "./PixelIcon";

interface FilePropertiesDialogProps {
  file: GameFile;
  onClose: () => void;
}

/**
 * 文件「属性」对话框：名称、类型、大小、修改时间（meta.modifiedAt）、描述（meta.description，若有）。
 * 修改时间仅在此处展示，文件列表与查看器默认不显示。
 */
export function FilePropertiesDialog({ file, onClose }: FilePropertiesDialogProps): ReactElement {
  const description = file.meta?.description;
  return (
    <Modal title={`${file.name} 属性`} onClose={onClose} width={420} className="xp-props-dialog">
      <div className="xp-props">
        <div className="xp-props-head">
          <PixelIcon name={iconForFile(file)} size={32} />
          <span className="xp-props-name">{file.name}</span>
        </div>
        <dl className="xp-props-list">
          <div className="xp-props-row">
            <dt>名称</dt>
            <dd>{file.name}</dd>
          </div>
          <div className="xp-props-row">
            <dt>类型</dt>
            <dd>{fileTypeLabel(file.type)}</dd>
          </div>
          <div className="xp-props-row">
            <dt>大小</dt>
            <dd>{fileSizeLabel(file)}</dd>
          </div>
          <div className="xp-props-row">
            <dt>修改时间</dt>
            <dd className="xp-props-mono">{fileModifiedLabel(file)}</dd>
          </div>
          {description && (
            <div className="xp-props-row">
              <dt>描述</dt>
              <dd>{description}</dd>
            </div>
          )}
        </dl>
      </div>
      <div className="xp-modal-actions">
        <button type="button" className="xp-btn xp-btn-primary" onClick={onClose}>
          确定
        </button>
      </div>
    </Modal>
  );
}
