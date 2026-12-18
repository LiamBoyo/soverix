// SPDX-License-Identifier: AGPL-3.0-or-later

import styles from '@app/features/soverix_typing_style/TypingStyle.module.css';
import {TypingStyleApi, typingStyleErrorText} from '@app/features/soverix_typing_style/TypingStyleApi';
import {typingStyleText} from '@app/features/soverix_typing_style/TypingStyleMessages';
import TypingStyles from '@app/features/soverix_typing_style/TypingStyles';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect, useState} from 'react';

/** Appearance settings: whether this user sees the custom typing indicators of others. Synced through the API. */
export const TypingStyleViewerSwitch: React.FC = observer(() => {
	useLingui();
	const {enabled, own} = TypingStyles;
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	useEffect(() => {
		TypingStyles.ensure();
	}, []);
	if (!enabled || !own) return null;
	const change = async (showOthers: boolean) => {
		setSaving(true);
		setError(null);
		try {
			TypingStyles.setOwn(await TypingStyleApi.update({show_others: showOthers}));
		} catch (failure) {
			setError(typingStyleErrorText(failure));
		} finally {
			setSaving(false);
		}
	};
	return (
		<>
			<Switch
				label={typingStyleText('showOthers')}
				description={typingStyleText('showOthersHint')}
				value={own.show_others}
				onChange={(value) => void change(value)}
				disabled={saving}
				data-flx="soverix-typing-style.typing-style-viewer-switch.switch"
			/>
			{error && (
				<div className={styles.error} role="alert" data-flx="soverix-typing-style.typing-style-viewer-switch.error">
					{error}
				</div>
			)}
		</>
	);
});
