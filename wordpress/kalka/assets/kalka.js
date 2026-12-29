// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Which contents show is kept as soon as one is switched. Without scripts, there is a button for it.
( () => {
	const form = document.querySelector( '.kalka .shows' );
	if ( ! form ) return;
	form.querySelector( '.save' ).hidden = true;
	const wrong = document.querySelector( '.kalka .pill.not-kept' );
	let turn = Promise.resolve();
	form.addEventListener( 'change', ( e ) => {
		// The whole list each time, one after the other: the last one sent is what one sees.
		const all = new FormData( form );
		all.set( 'quiet', '1' );
		turn = turn.then( async () => {
			let kept = false;
			try {
				const a = await fetch( form.action, { method: 'POST', body: all, credentials: 'same-origin' } );
				kept = a.ok && true === ( await a.json() ).success;
			} catch {}
			wrong.hidden = kept;
			if ( ! kept ) e.target.checked = ! e.target.checked;
		} );
	} );
} )();
