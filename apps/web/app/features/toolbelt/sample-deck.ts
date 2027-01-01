export interface SampleDeck {
  readonly body: string;
  readonly name: string;
  readonly note: string;
}

export const SAMPLE_DECK: SampleDeck = {
  body: `Pokémon: 23
4 Dreepy TWM 128
4 Drakloak TWM 129
3 Dragapult ex TWM 130
2 Duskull SFA 18
2 Dusclops SFA 19
2 Dusknoir SFA 20
2 Budew PRE 4
1 Bloodmoon Ursaluna ex TWM 141
1 Fezandipiti ex SFA 38
1 Latias ex SSP 76
1 Munkidori TWM 95

Trainer: 24
4 Boss's Orders MEG 114
4 Buddy-Buddy Poffin TWM 223
2 Jamming Tower TWM 153
4 Lillie's Determination MEG 119
3 Night Stretcher SSP 251
3 Rare Candy MEG 125
4 Ultra Ball MEG 131

Energy: 13
4 Basic Fire Energy SVE 10
4 Basic Psychic Energy SVE 5
3 Basic Darkness Energy SVE 7
2 Neo Upper Energy TEF 162

Total Cards: 60`,
  name: "Dragapult Dusknoir",
  note: "A current Standard Dragapult list. Paste into Deck Check, Deck Audit, or the Workshop.",
};
