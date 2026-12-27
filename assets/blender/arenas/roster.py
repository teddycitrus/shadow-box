"""Who sits in the stands: body, skin, hair and clothes per spectator, all CC0 MakeHuman assets."""

M, F = 1.0, 0.0


def _p(race, gender, age, skin, hair, clothes, weight=0.5, muscle=0.5, height=0.5, cheer=0, yaw=0, tint=1):
    return dict(race=race, gender=gender, age=age, skin=skin, hair=hair, clothes=clothes.split(), weight=weight, muscle=muscle,
                height=height, cheer=cheer, yaw=yaw, tint=tint)


CROWD = [
    _p('caucasian', M, 0.5, 'middleage_caucasian_male', 'short01', 'male_casualsuit01 shoes01', yaw=8),
    _p('african', M, 0.45, 'young_african_male', 'short02', 'male_casualsuit02 shoes02', muscle=0.7, cheer=1, yaw=-6),
    _p('asian', F, 0.45, 'young_asian_female', 'long01', 'female_casualsuit01 shoes03', height=0.45, yaw=-10),
    _p('caucasian', M, 0.65, 'middleage_caucasian_male', 'short03', 'male_elegantsuit01 shoes04', weight=0.75, cheer=2, yaw=5),
    _p('african', F, 0.5, 'middleage_african_female', 'afro01', 'female_casualsuit02 shoes03', weight=0.6, cheer=1),
    _p('asian', M, 0.5, 'young_asian_male', 'short04', 'male_casualsuit03 shoes01', yaw=12),
    _p('caucasian', F, 0.45, 'young_caucasian_female', 'ponytail01', 'female_sportsuit01 shoes02', cheer=2, yaw=-8),
    _p('african', M, 0.6, 'middleage_african_male', None, 'male_casualsuit04 shoes05', weight=0.7, muscle=0.7, yaw=-4),
    _p('caucasian', M, 0.45, 'young_caucasian_male', 'short02', 'male_casualsuit05 shoes02', cheer=1, yaw=10),
    _p('asian', F, 0.55, 'middleage_asian_female', 'bob01', 'female_elegantsuit01 shoes03', yaw=6),
    _p('caucasian', M, 0.8, 'old_caucasian_male', 'short03', 'male_casualsuit06 shoes05', weight=0.6, cheer=2, yaw=-12),
    _p('african', M, 0.5, 'young_african_male', 'short04', 'male_worksuit01 shoes06', muscle=0.6, cheer=2, yaw=4),
    _p('caucasian', F, 0.6, 'middleage_caucasian_female', 'bob02', 'female_casualsuit02 shoes03', weight=0.65, cheer=1, yaw=9),
    _p('asian', M, 0.65, 'middleage_asian_male', 'short01', 'male_casualsuit02 shoes01', weight=0.6, cheer=1, yaw=-9),
    _p('african', F, 0.45, 'young_african_female', 'braid01', 'female_casualsuit01 shoes02', height=0.55, cheer=2, yaw=7),
    _p('caucasian', M, 0.55, 'young_caucasian_male2', None, 'male_casualsuit03 shoes05', weight=0.8, muscle=0.6, yaw=-5),
    _p('caucasian', F, 0.45, 'young_caucasian_female2', 'long01', 'female_elegantsuit01 shoes03', height=0.55, cheer=1, yaw=-14),
    _p('african', M, 0.75, 'old_african_male', 'short02', 'male_elegantsuit01 shoes04', cheer=2, yaw=10),
    _p('asian', M, 0.42, 'young_asian_male', 'short02', 'male_casualsuit06 shoes02', cheer=2, yaw=-3),
    _p('caucasian', M, 0.5, 'middleage_caucasian_male', 'short04', 'male_casualsuit04 shoes01 fedora01', weight=0.6, cheer=1, yaw=3),
    _p('african', F, 0.55, 'middleage_african_female', 'short02', 'female_sportsuit01 shoes02', weight=0.55, yaw=-7),
]
