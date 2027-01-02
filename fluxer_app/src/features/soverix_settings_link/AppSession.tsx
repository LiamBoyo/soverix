// SPDX-License-Identifier: AGPL-3.0-or-later

import {Routes} from '@app/app/Routes';
import type {RuntimeConfigSnapshot} from '@app/features/app/state/InstanceSnapshotStore';
import * as AuthenticationCommands from '@app/features/auth/commands/AuthenticationCommands';
import {AuthRuntimeTargetGate} from '@app/features/auth/flow/AuthRuntimeTargetGate';
import {AuthProgressText, AuthStep} from '@app/features/auth/flow/AuthStep';
import {useAuthPresentation} from '@app/features/auth/flow/useAuthPresentation';
import {AuthCardVariant} from '@app/features/auth/state/AuthLayoutContext';
import {safeRedirectTarget} from '@app/features/auth/utils/SafeRedirect';
import {Trans} from '@lingui/react/macro';
import {observer} from 'mobx-react-lite';
import {useEffect, useRef} from 'react';

export interface AppSession {
	readonly userId: string;
	readonly token: string;
}

declare global {
	interface Window {
		/** Set by the mobile app in its own web view, before the page loads, so that the token is never in an address. */
		soverixAppSession?: AppSession;
	}
}

/** The sign-in the mobile app brought along. Handed out once. */
export function takeAppSession(): AppSession | null {
	const session = window.soverixAppSession;
	delete window.soverixAppSession;
	return session && typeof session.userId === 'string' && typeof session.token === 'string' ? session : null;
}

interface AppSessionSignInProps {
	readonly session: AppSession;
	readonly onFailed: () => void;
}

const SignIn = ({
	session,
	onFailed,
	runtimeSnapshot,
}: AppSessionSignInProps & {runtimeSnapshot: RuntimeConfigSnapshot}) => {
	const started = useRef(false);
	useEffect(() => {
		if (started.current) return;
		started.current = true;
		const redirectPath =
			safeRedirectTarget(new URLSearchParams(window.location.search).get('redirect_to')) ?? Routes.ME;
		AuthenticationCommands.completeLogin({...session, runtimeSnapshot}, {redirectPath}).catch(onFailed);
	}, [session, onFailed, runtimeSnapshot]);
	return (
		<AuthStep
			title={<Trans>Signing you in</Trans>}
			subtitle={
				<AuthProgressText data-flx="soverix-settings-link.app-session-sign-in.hint">
					<Trans>This only takes a moment.</Trans>
				</AuthProgressText>
			}
			subtitleRole="status"
			data-flx="soverix-settings-link.app-session-sign-in.progress"
		/>
	);
};

export const AppSessionSignIn = observer(({session, onFailed}: AppSessionSignInProps) => {
	useAuthPresentation({variant: AuthCardVariant.COMPACT});
	return (
		<AuthRuntimeTargetGate data-flx="soverix-settings-link.app-session-sign-in.gate">
			{(runtimeSnapshot) => (
				<SignIn
					session={session}
					onFailed={onFailed}
					runtimeSnapshot={runtimeSnapshot}
					data-flx="soverix-settings-link.app-session-sign-in.sign-in"
				/>
			)}
		</AuthRuntimeTargetGate>
	);
});
