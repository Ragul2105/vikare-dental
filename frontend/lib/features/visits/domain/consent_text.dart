/// Wording of the clinic's "Permission for dental procedure(s)" form, taken
/// from the Vikare consent book (English and Tamil pages).
///
/// `{doctor}` is replaced with the treating doctor's name. Text wrapped in
/// `**...**` is shown in bold, as on the printed form.
class ConsentText {
  const ConsentText({
    required this.languageCode,
    required this.languageLabel,
    required this.title,
    this.subtitle,
    required this.intro,
    required this.proceduresLabel,
    required this.paragraphs,
    required this.signerHeading,
    required this.signerNameLabel,
    required this.relationshipLabel,
    required this.relationshipNote,
    required this.signedBySelfLabel,
    required this.signedByOtherLabel,
    required this.signatureLabel,
    required this.dateLabel,
    required this.doctorLabel,
    required this.dentistHeading,
    required this.dentistBody,
    required this.dentistNameLabel,
    required this.dentistNotesLabel,
    required this.footer,
  });

  final String languageCode;
  final String languageLabel;
  final String title;
  final String? subtitle;
  final String intro;
  final String proceduresLabel;
  final List<String> paragraphs;
  final String signerHeading;
  final String signerNameLabel;
  final String relationshipLabel;
  final String relationshipNote;
  final String signedBySelfLabel;
  final String signedByOtherLabel;
  final String signatureLabel;
  final String dateLabel;
  final String doctorLabel;
  final String dentistHeading;
  final String dentistBody;
  final String dentistNameLabel;
  final String dentistNotesLabel;
  final String footer;

  static const clinicName = 'VIKARE DENTAL CLINIC';
  static const clinicAddress =
      'No. 42, Lawspet Main Road, Pakkamudianpet, Puducherry - 605 008. '
      'Ph: 0413-2249081, Cell: 94892 37905';

  static ConsentText of(String languageCode) =>
      languageCode == 'ta' ? tamil : english;

  static const english = ConsentText(
    languageCode: 'en',
    languageLabel: 'English',
    title: 'CONSENT FORM',
    subtitle: 'PERMISSION FOR DENTAL PROCEDURE (S)',
    intro:
        'I hereby authorize Dr. {doctor} and his/her associates to perform '
        'upon me or the named patient the following procedure (s):',
    proceduresLabel: 'Procedure (s)',
    paragraphs: [
      'Dr. {doctor} has **fully** explained to me the purpose of the '
          'procedure (s) and has also informed me of expected benefits and '
          'complications (from known and unknown causes), attendant '
          'discomforts and risks that may arise, as well as possible '
          'alternatives to the proposed treatment, including no treatment. '
          'The attendant risks of no treatment have also been discussed. I '
          'have been given an opportunity to ask questions, and all my '
          'questions have been answered fully and satisfactorily.',
      'I understand that during the course of the procedure (s), '
          '**unforeseen conditions** may arise, which necessitate procedures '
          'different from those contemplated. **I therefore, consent** to the '
          'performance of additional procedure (s) that the above-named '
          'dentist or his/her associates may consider necessary.',
      'I acknowledge that **no guarantees** or assurances have been made to '
          'me concerning the results intended from the procedure (s).',
      '**I confirm that I have read and fully understand** the above and '
          'that all blank spaces have been completed prior to my signing.',
    ],
    signerHeading: 'PATIENT / RELATIVE / GUARDIAN*',
    signerNameLabel: 'Name',
    relationshipLabel: 'Relationship',
    relationshipNote: '* If signed by person other than patient',
    signedBySelfLabel: 'Patient',
    signedByOtherLabel: 'Relative / Guardian',
    signatureLabel: 'Signature',
    dateLabel: 'Date',
    doctorLabel: 'Dr.',
    dentistHeading: 'DENTIST CERTIFICATION',
    dentistBody:
        'I HEREBY CERTIFY THAT I HAVE EXPLAINED THE NATURE, PURPOSE, '
        'BENEFITS, RISKS OF AND ALTERNATIVES TO (INCLUDING NO TREATMENT AND '
        'ATTENDANT RISKS), THE PROPOSED PROCEDURE (S). I HAVE OFFERED TO '
        'ANSWER ANY QUESTIONS AND HAVE FULLY ANSWERED ALL SUCH QUESTIONS. I '
        'BELIEVE THAT THE PATIENT / RELATIVE / GUARDIAN FULLY UNDERSTANDS '
        'WHAT I HAVE EXPLAINED AND ANSWERED.',
    dentistNameLabel: "Dentist's name",
    dentistNotesLabel: 'Notes',
    footer:
        "Note: This document must be made part of the patient's dental record.",
  );

  static const tamil = ConsentText(
    languageCode: 'ta',
    languageLabel: 'தமிழ்',
    title: 'ஒப்புதல் படிவம்',
    intro:
        'நான் இங்கு அறிந்திருப்பது டாக்டர் {doctor} மற்றும் அவரை சார்ந்த '
        'மருத்துவர்கள் எனக்கு (அ) இங்கு பெயர் குறிப்பிட்டுள்ள நோயாளிக்கு '
        'பின்வரும் நடைமுறை சிகிச்சை அளிக்க ஒப்புதல் அளித்துள்ளேன்.',
    proceduresLabel: 'சிகிச்சை முறை(கள்)',
    paragraphs: [
      'டாக்டர் {doctor} என்னிடம், இச்சிகிச்சையின் முக்கியத்துவம் குறித்து '
          '**முழுமையாக** விளக்கியுள்ளார். அது மட்டுமின்றி இச்சிகிச்சையின் '
          'பயன்குறித்தும் சிக்கலான நிலை குறித்தும். (தெரிந்த மற்றும் தெரியாத '
          'காரணங்கள்) உடல் நலமின்மை மற்றும் அபாயம் அதன் விளைவாக நிகழக்கூடிய '
          'அடுத்தடுத்த விளைவுகள் குறித்தும் மருத்துவம் செய்வதாலும், செய்யாமல் '
          'இருப்பதாலும் நிகழக்கூடிய விளைவுகள் பற்றியும் தெரிவிக்கப்பட்டு '
          'இருக்கிறது. எனக்கு கேள்விக் கேட்க முழு உரிமை வழங்கப்பட்டது '
          'மட்டுமின்றி, எனது அனைத்து கேள்விகளுக்கும் முழுமையாகவும் '
          'திருப்திகரமாகவும் பதில் அளிக்கப்பட்டது.',
      'இச்சிகிச்சை நடைபெறும் பொழுது **மாற்று நிலை ஏற்பட வாய்ப்புண்டு '
          'என்பதை நான் நன்றாக அறிவேன்.** அக்கட்டத்தில் மேற்குறிப்பிட்ட டாக்டர் '
          'மற்றும் அவரைச் சார்ந்த மருத்துவர்கள் அந்த மாற்று நிலைக்கு ஏற்ப '
          'மேற்படி சிகிச்சை செய்ய அனுமதிக்கிறேன்.',
      'இச்சோதனை செயல்படுத்தும் நோக்கத்தின் முடிவில் ஏற்படும் விளைவுகளுக்கு '
          '**எந்தவித உத்திரவாதமும்** உறுதிமொழியும் அளிக்கப்படவில்லை என்பதை '
          'நான் நன்கு அறிவேன்.',
      'மேற்குறிப்பிட்ட அனைத்து செய்திகளையும் **நான் படித்து முழுமையும் '
          'புரிந்து கொண்டேன்.** அதுமட்டுமின்றி மேலே உள்ள அனைத்து '
          'வெற்றிடங்களும் நான் கையொப்பமிடும் முன்பே பூர்த்திசெய்யப்பட்டது '
          'என்பதையும் நான் நன்கு அறிவேன் என உறுதியளிக்கிறேன்.',
    ],
    signerHeading: 'நோயாளி / உறவினர் / காப்பாளர்',
    signerNameLabel: 'பெயர்',
    relationshipLabel: 'உறவு முறை',
    relationshipNote:
        '(இங்கு கையொப்பமிடும் நபர் நோயாளி தவிர மற்ற உறவாக இருந்தால்)',
    signedBySelfLabel: 'நோயாளி',
    signedByOtherLabel: 'உறவினர் / காப்பாளர்',
    signatureLabel: 'கையொப்பம்',
    dateLabel: 'நாள்',
    doctorLabel: 'டாக்டர்',
    dentistHeading: 'மருத்துவர் சான்றிதழ்',
    dentistBody:
        'நான் இங்கு இயற்கை, நோக்கம், பயன், சிக்கல் உடைய மற்றும் அடுத்தடுத்து '
        'நிகழக்கூடிய விளைவை (மருத்துவம் செய்வதாலும், செய்யாமல் இருப்பதாலும் '
        'நிகழக்கூடிய விளைவுகள் மற்றும் உடல் நலமின்மை உட்பட) குறித்து '
        'முன்கூட்டியே போதிய விளக்கம் தந்தாகி விட்டது எனவும், நோயாளி (அ) '
        'அவரைச் சார்ந்தவர் கேட்ட அனைத்து கேள்விகளுக்கும் முழுமையாக பதில் '
        'அளித்தாகிவிட்டது எனவும், நான் கூறிய விளக்கங்கள் மற்றும் பதில்கள் '
        'நோயாளி / உறவினர் / காப்பாளர்களுக்கு போதிய அளவும் புரியும் '
        'வகையிலும் இருக்கும் என நான் உறுதியளிக்கிறேன்.',
    dentistNameLabel: 'டாக்டர் பெயர்',
    dentistNotesLabel: 'குறிப்பு',
    footer:
        "குறிப்பு : இந்த கோப்பு (Patient's Dental Record) நோயாளியின் "
        'பல்லுக்குரிய பதிவின் முக்கிய பகுதி',
  );
}
