# 노션 IG 피드 미리보기 위젯

노션 콘텐츠 캘린더를 인스타그램 프로필 그리드처럼 보여주는 **무료** 위젯이에요.
캘린더에서 게시 날짜를 바꾸고 **REFRESH**를 누르면 피드 순서가 바로 바뀌어요.

- 간격 없는 3열 그리드, 프로필, 하이라이트
- 상태별 색상 점, 마우스를 올리면 제목·날짜 표시, 클릭하면 노션 페이지 열기
- 내 Vercel 계정에 직접 띄우는 방식이라 **비용 0원**이고, 내 노션 데이터는 다른 사람이 볼 수 없어요

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fbukad5oo-web%2Fnotion-ig-feed-widget&env=NOTION_TOKEN%2CDATABASE_ID%2CACCESS_KEY&envDescription=%EB%85%B8%EC%85%98+%EC%97%B0%EA%B2%B0+%ED%86%A0%ED%81%B0%2C+%EC%BD%98%ED%85%90%EC%B8%A0+DB+%EB%A7%81%ED%81%AC%2C+%EC%9C%84%EC%A0%AF+%EB%B9%84%EB%B0%80+%ED%82%A4&envLink=https%3A%2F%2Fgithub.com%2Fbukad5oo-web%2Fnotion-ig-feed-widget%233-vercel%EC%97%90-%EB%B0%B0%ED%8F%AC%ED%95%98%EA%B8%B0&project-name=notion-ig-feed-widget&repository-name=notion-ig-feed-widget)

---

## 준비물

- 노션 계정 (무료 가능, **개인 워크스페이스** 추천)
- GitHub 계정 (무료)
- Vercel 계정 (무료 Hobby 플랜, GitHub로 가입)

소요 시간은 약 15분이에요.

## 1. 노션 DB 준비하기

콘텐츠 DB에 아래 속성이 있어야 해요. **이름 철자까지 똑같이** 만들어주세요.

| 속성 이름 | 유형 | 설명 |
|---|---|---|
| (제목) | 제목 | 게시물 제목 |
| `게시일` | 날짜 | 이 순서대로 피드가 정렬돼요 |
| `썸네일` | 파일과 미디어 | 피드에 보일 이미지 (`섬네일` 아님 주의!) |
| `상태` | 상태 또는 선택 | 색상 점으로 표시돼요 (선택 사항) |
| `플랫폼` | 다중 선택 | 인스타 게시물만 거를 때 사용 (선택 사항) |

> 💡 템플릿을 복제해서 시작하면 이 단계를 건너뛸 수 있어요.

## 2. 노션 연결(토큰) 만들기

1. 노션 **설정 → 개발자 도구 → 개발자 연결** (또는 notion.so/profile/integrations)
2. **+ 신규 연결** → 이름 `IG Feed Widget` → 인증 방법 **API 토큰** → 워크스페이스 선택
3. **기능**: ✅ 콘텐츠 읽기만 체크 (업데이트·삽입은 해제), 사용자 기능은 **사용자 정보 없음**
4. **API 토큰** 복사 (`ntn_`으로 시작, 절대 공유 금지)
5. **콘텐츠 사용 권한** 탭 → **편집 권한** → 내 콘텐츠 DB 선택 → 저장
6. 콘텐츠 DB **원본**을 열고 `···` → **링크 복사**

⚠️ **"개인 액세스 토큰" 탭은 쓰지 마세요.** 내가 볼 수 있는 모든 페이지에 접근할 수 있어요.
⚠️ 회사 워크스페이스에서는 "내부 연결을 생성할 권한이 없습니다"가 뜰 수 있어요. 이땐 관리자에게 요청하거나 개인 워크스페이스를 쓰세요.

## 3. Vercel에 배포하기

1. 위의 **Deploy with Vercel** 버튼 클릭
2. GitHub로 로그인 → 저장소 이름 확인 → **Create**
3. 환경 변수 3개 입력 (Key와 Value 칸을 헷갈리지 마세요!)

| Key | Value |
|---|---|
| `NOTION_TOKEN` | 2단계의 `ntn_…` 토큰 |
| `DATABASE_ID` | 2단계에서 복사한 DB 링크 |
| `ACCESS_KEY` | 직접 정한 비밀 키 (길고 무작위로, 예: `feed-7Kq2xP9vLw3`) |

4. **Deploy** → 1분 뒤 완료
5. 프로젝트 **Domains**에 있는 주소를 복사 (예: `notion-ig-feed-widget-abc.vercel.app`)

## 4. 노션에 붙이기

1. 주소 뒤에 키를 붙여요: `https://내주소.vercel.app/?key=내비밀키`
2. 먼저 브라우저에서 열어 피드가 뜨는지 확인
3. 노션 페이지에서 `/임베드` → 주소 붙여넣기 → **링크 임베드**
4. 옆에 캘린더 보기를 두면 완성!

## 꾸미기 (선택)

Vercel **Settings → Environment Variables**에 추가하고 **Redeploy** 하세요.

| Key | 예시 | 설명 |
|---|---|---|
| `IG_HANDLE` | `@my.brand` | 상단 계정명 |
| `PROFILE_NAME` | `My Brand` | 프로필 이름 |
| `PROFILE_BIO` | `첫 줄\n둘째 줄` | 소개글 (줄바꿈은 `\n`) |
| `AVATAR_URL` | `https://…/profile.jpg` | 프로필 이미지 주소 |
| `HIGHLIGHTS` | `Events\|https://…jpg,BTS\|https://…jpg` | 하이라이트 (이미지 없이 `Events\|,BTS\|`도 가능) |
| `PLATFORM_VALUES` | `Instagram` 또는 `IG,IG&TikTok` | 이 옵션이 있는 게시물만 표시 |
| `GRID_RATIO` | `3/4` (기본) 또는 `1/1` | 타일 비율 |
| `DATE_PROP` · `THUMB_PROP` · `STATUS_PROP` · `PLATFORM_PROP` | `게시일` 등 | 속성 이름을 다르게 지었을 때 |

## 자주 막히는 곳

| 화면에 뜨는 문구 | 해결 |
|---|---|
| 접근 권한이 없어요 | 주소 뒤 `?key=` 값이 `ACCESS_KEY`와 정확히 같은지 확인 |
| 환경 변수가 비어 있어요 | Key 칸에 토큰을 넣지 않았는지 확인 → 고친 뒤 **Redeploy** |
| API token is invalid | 토큰을 재생성했다면 새 토큰으로 바꾸고 **Redeploy** |
| Could not find database | ① 원본 DB에 연결을 붙였는지 ② DB가 **휴지통**에 있지 않은지 ③ 링크가 원본 DB인지 |
| 사진 대신 제목만 보여요 | 속성 이름이 `썸네일`인지, 이미지가 실제로 올라가 있는지 확인 |
| 값을 바꿨는데 그대로예요 | Vercel은 환경 변수를 바꾼 뒤 **Redeploy**해야 반영돼요 |

## 보안

- 연결은 내가 고른 DB만, 읽기 전용으로 볼 수 있어요.
- 토큰은 Vercel 서버에만 저장되고 화면에 노출되지 않아요.
- `?key=` 없이 접속하면 아무것도 보이지 않아요. 키가 포함된 주소는 공유하지 마세요.
- 캡처를 공유할 때는 토큰과 키를 꼭 가려주세요.

## 라이선스

MIT. 자유롭게 쓰고 고치고 공유하셔도 돼요.
이 프로젝트는 Instagram 및 Meta와 관련이 없는 개인 제작 도구예요.
