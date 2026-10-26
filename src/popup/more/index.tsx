import { useTranslation } from "react-i18next";
import {
  ClearOutlined,
  CloudSyncOutlined,
  FileTextOutlined,
  ProfileOutlined,
} from '@ant-design/icons';
import MoreConfigView from "./config";
import SubscribeView from "./subscribe";
import TipIcon from "@/components/data/tip-icon";
import { Md } from "@/components/data/markdown";
import PresetPanel from "./preset";
import SiteCleanupView from "./site-cleanup";
import { PanelSection } from "../layout/panel-section";

export type MoreViewProps = {
}

export const MoreView = ({ }: MoreViewProps) => {
  const [t] = useTranslation()

  return <div className="h-full overflow-y-auto no-scrollbar flex flex-col gap-3 pb-1">
    <PanelSection
      icon={<ProfileOutlined />}
      title={t('label.preset-panel')}
      bodyClassName="p-2"
    >
      <PresetPanel />
    </PanelSection>

    <PanelSection
      icon={<FileTextOutlined />}
      title={t('label.config-file')}
      bodyClassName="p-2"
    >
      <MoreConfigView className="grid grid-cols-2 gap-2 [&_.ant-btn]:w-full" />
    </PanelSection>

    <PanelSection
      icon={<CloudSyncOutlined />}
      title={t('label.subscribe')}
      help={<TipIcon.Question content={<Md>{t('desc.subscribe', { joinArrays: '\n\n' })}</Md>} />}
      bodyClassName="p-2"
    >
      <SubscribeView />
    </PanelSection>

    <PanelSection
      icon={<ClearOutlined />}
      title={t('label.site-cleanup')}
      help={<TipIcon.Question content={<Md>{t('desc.site-cleanup', { joinArrays: '\n\n' })}</Md>} />}
      bodyClassName="p-0 overflow-hidden"
    >
      <SiteCleanupView />
    </PanelSection>
  </div>
}

export default MoreView
